"""Kaggle GPU Script: Fine-tune Qwen3-4B on Tamil Nadu Grocery KG SFT Dataset."""

import os
import subprocess
import sys
from pathlib import Path

# Install Unsloth & TRL on Kaggle GPU runtime
subprocess.check_call(
    [
        sys.executable,
        "-m",
        "pip",
        "install",
        "-q",
        "--upgrade",
        "unsloth",
        "trl",
        "datasets",
        "accelerate",
        "bitsandbytes",
    ]
)

import torch
from datasets import load_dataset
from trl import SFTConfig, SFTTrainer
from unsloth import FastLanguageModel

print("CUDA available:", torch.cuda.is_available())
if torch.cuda.is_available():
    print("GPU:", torch.cuda.get_device_name(0))

# Locate dataset (Kaggle mounts dataset at /kaggle/input/tamil-nadu-grocery-kg-sft/)
dataset_candidates = [
    Path("/kaggle/input/tamil-nadu-grocery-kg-sft/tamil_grocery_sft.jsonl"),
    Path("/kaggle/input/datasets/rakshithganjimut/tamil-nadu-grocery-kg-sft/tamil_grocery_sft.jsonl"),
]
dataset_path = next((p for p in dataset_candidates if p.exists()), None)
if dataset_path is None:
    raise FileNotFoundError(f"Could not find tamil_grocery_sft.jsonl in {os.listdir('/kaggle/input')}")

print(f"Using dataset: {dataset_path}")

MAX_SEQ_LEN = 1024
model, tokenizer = FastLanguageModel.from_pretrained(
    model_name="unsloth/Qwen3-4B-unsloth-bnb-4bit",
    max_seq_length=MAX_SEQ_LEN,
    dtype=torch.float16,
    load_in_4bit=True,
)

model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_alpha=16,
    lora_dropout=0.0,
    bias="none",
    use_gradient_checkpointing="unsloth",
    random_state=42,
)

raw_dataset = load_dataset("json", data_files=str(dataset_path), split="train")


def format_chat(example: dict) -> dict:
    text = tokenizer.apply_chat_template(
        example["messages"],
        tokenize=False,
        add_generation_prompt=False,
    )
    return {"text": text}


formatted_dataset = raw_dataset.map(format_chat, remove_columns=raw_dataset.column_names)
# Split 90% train / 10% eval so we can report real held-out metrics
split_ds = formatted_dataset.train_test_split(test_size=0.1, seed=42)
train_ds = split_ds["train"]
eval_ds = split_ds["test"]
print(f"Train examples: {len(train_ds)} | Eval examples: {len(eval_ds)}")

trainer = SFTTrainer(
    model=model,
    processing_class=tokenizer,
    train_dataset=train_ds,
    eval_dataset=eval_ds,
    args=SFTConfig(
        output_dir="/kaggle/working/checkpoints",
        dataset_text_field="text",
        max_length=MAX_SEQ_LEN,
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        num_train_epochs=3,
        learning_rate=2e-4,
        logging_steps=10,
        eval_strategy="epoch",
        save_strategy="no",
        fp16=True,
        bf16=False,
        optim="adamw_8bit",
        seed=42,
        report_to="none",
    ),
)

train_stats = trainer.train()
eval_metrics = trainer.evaluate()
print("=== TRAINING METRICS ===", train_stats.metrics)
print("=== EVAL METRICS ===", eval_metrics)
if torch.cuda.is_available():
    print(f"Peak GPU Memory (GB): {torch.cuda.max_memory_allocated() / 1e9:.2f}")

# Save LoRA adapter
lora_dir = "/kaggle/working/qwen3-4b-tamil-grocery-lora"
model.save_pretrained(lora_dir)
tokenizer.save_pretrained(lora_dir)
print(f"Saved LoRA adapter to {lora_dir}")

# Quick inference check
FastLanguageModel.for_inference(model)
test_messages = [
    {
        "role": "system",
        "content": (
            "நீங்கள் தமிழ்நாட்டில் உள்ள ஒரு அன்பான மளிகைக் கடைக்காரர் (Tamil Nadu local grocery shopkeeper). "
            "வாடிக்கையாளர்கள் தமிழ் அல்லது Tanglish-இல் கேட்கும் பொருட்களை Knowledge Graph உதவியுடன் சரியாகப் புரிந்து, "
            "இயல்பான உள்ளூர் தமிழ் நடையில் பதில் சொல்லுங்கள்."
        ),
    },
    {
        "role": "user",
        "content": (
            "KG Context (Tamil Nadu Grocery Knowledge Graph):\n"
            "- [ponni arisi] -> பொன்னி அரிசி (Ponni Boiled Rice) | Est. Qty: 2 கிலோ | ~₹62/kg\n"
            "- [mallattai] -> வேர்க்கடலை (Peanut / Groundnut) | Est. Qty: 1 அரை கிலோ | ~₹140/500g\n"
            "- [kal uppu] -> கல் உப்பு (Rock Salt / Crystal Salt) | Est. Qty: 1 பாக்கெட் | ~₹20/packet\n\n"
            "Customer: Anna 2 kg ponni arisi, arai kilo mallattai, oru packet kal uppu podunga"
        ),
    },
]
inputs = tokenizer.apply_chat_template(
    test_messages,
    tokenize=True,
    add_generation_prompt=True,
    return_tensors="pt",
).to("cuda")

import time
t0 = time.perf_counter()
outputs = model.generate(input_ids=inputs, max_new_tokens=200, temperature=0.3, use_cache=True)
dt = time.perf_counter() - t0
gen_tokens = outputs.shape[1] - inputs.shape[1]
print(f"\n=== FINE-TUNED SAMPLE REPLY ({gen_tokens} tokens in {dt:.2f}s = {gen_tokens/dt:.1f} tok/s) ===")
print(tokenizer.decode(outputs[0][inputs.shape[1]:], skip_special_tokens=True))

# Export Q4_K_M GGUF for Ollama (best-effort; LoRA adapter is already saved)
try:
    gguf_dir = "/kaggle/working/qwen3-4b-tamil-grocery-gguf"
    model.save_pretrained_gguf(gguf_dir, tokenizer, quantization_method="q4_k_m")
    print(f"Exported GGUF to {gguf_dir}")
except Exception as gguf_err:
    print(f"GGUF export skipped/failed ({gguf_err}); LoRA adapter is saved at {lora_dir}")
