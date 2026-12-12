"""QLoRA Fine-Tuning Script for Qwen3-4B on Tamil Nadu Local Grocery SFT Data.

Hardware Note:
- Fine-tuning a 4B parameter model requires a CUDA GPU (>= 12 GB VRAM recommended, e.g., T4 16GB on Google Colab / Kaggle / RTX 3060+).
- Run this script on a GPU machine, then import the exported GGUF/merged model into Ollama.

Dependencies (install on GPU machine):
    pip install unsloth datasets trl transformers accelerate bitsandbytes
"""

from __future__ import annotations

import argparse
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fine-tune Qwen3-4B with QLoRA on Tamil grocery KG data.")
    parser.add_argument("--model_name", type=str, default="unsloth/Qwen3-4B-unsloth-bnb-4bit")
    parser.add_argument("--dataset_path", type=str, default="data/tamil_grocery_sft.jsonl")
    parser.add_argument("--output_dir", type=str, default="outputs/qwen3-4b-tamil-grocery-lora")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch_size", type=int, default=2)
    parser.add_argument("--grad_accum", type=int, default=4)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--max_seq_len", type=int, default=1024)
    parser.add_argument("--export_gguf", action="store_true", help="Export Q4_K_M GGUF for Ollama after training.")
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    try:
        import torch
        from datasets import load_dataset
        from trl import SFTConfig, SFTTrainer
        from unsloth import FastLanguageModel
    except ImportError as exc:
        raise SystemExit(
            f"Missing GPU fine-tuning dependencies ({exc}).\n"
            "Install on a CUDA GPU environment with:\n"
            "  pip install unsloth datasets trl transformers accelerate bitsandbytes"
        ) from exc

    if not torch.cuda.is_available():
        raise SystemExit(
            "No CUDA GPU detected on this machine. "
            "Fine-tuning Qwen3-4B on CPU is not practical; run this script on a GPU (e.g., Colab T4)."
        )

    dataset_file = Path(args.dataset_path)
    if not dataset_file.exists():
        raise SystemExit(f"Dataset not found at {dataset_file}. Run `python3 generate_dataset.py` first.")

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.model_name,
        max_seq_length=args.max_seq_len,
        dtype=None,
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

    raw_dataset = load_dataset("json", data_files=str(dataset_file), split="train")

    def format_chat(example: dict) -> dict:
        text = tokenizer.apply_chat_template(
            example["messages"],
            tokenize=False,
            add_generation_prompt=False,
        )
        return {"text": text}

    formatted_dataset = raw_dataset.map(format_chat, remove_columns=raw_dataset.column_names)

    trainer = SFTTrainer(
        model=model,
        processing_class=tokenizer,
        train_dataset=formatted_dataset,
        args=SFTConfig(
            output_dir=args.output_dir,
            dataset_text_field="text",
            max_length=args.max_seq_len,
        args=SFTConfig(
            output_dir=args.output_dir,
            per_device_train_batch_size=args.batch_size,
            gradient_accumulation_steps=args.grad_accum,
            num_train_epochs=args.epochs,
            learning_rate=args.lr,
            logging_steps=10,
            save_strategy="epoch",
            fp16=not torch.cuda.is_bf16_supported(),
            bf16=torch.cuda.is_bf16_supported(),
            optim="adamw_8bit",
            seed=42,
        ),
    )

    trainer.train()
    model.save_pretrained(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    print(f"LoRA adapter saved to {args.output_dir}")

    if args.export_gguf:
        gguf_dir = f"{args.output_dir}-gguf"
        model.save_pretrained_gguf(gguf_dir, tokenizer, quantization_method="q4_k_m")
        print(f"GGUF exported to {gguf_dir}. Import into Ollama with:")
        print(f"  ollama create qwen3-4b-tamil-grocery -f Modelfile")


if __name__ == "__main__":
    main()
