"""Simple terminal chat app for a local Ollama server."""

import argparse
import sys

from ollama import chat, list as list_models


DEFAULT_MODEL = "llama3.2:3b"
DEFAULT_HOST = "http://localhost:11434"


def available_models() -> list[str]:
    try:
        response = list_models()
        return [m.model for m in response.models]
    except Exception as exc:
        print(f"Could not reach Ollama at {DEFAULT_HOST}: {exc}")
        print("Make sure Ollama is running (it often already is as a Windows service).")
        sys.exit(1)


def pick_model(requested: str | None) -> str:
    models = available_models()
    if not models:
        print("No models found. Pull one first, e.g.  ollama pull llama3.2:3b")
        sys.exit(1)

    if requested:
        if requested not in models:
            print(f"Model '{requested}' not found.\nAvailable: {', '.join(models)}")
            sys.exit(1)
        return requested

    if DEFAULT_MODEL in models:
        return DEFAULT_MODEL
    return models[0]


def run_chat(model: str) -> None:
    messages: list[dict[str, str]] = []

    print(f"Chatting with {model}")
    print("Type your message and press Enter. Commands: /clear, /model, /quit\n")

    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nBye.")
            break

        if not user_input:
            continue

        if user_input.lower() in {"/quit", "/exit", "/q"}:
            print("Bye.")
            break

        if user_input.lower() == "/clear":
            messages.clear()
            print("Conversation cleared.\n")
            continue

        if user_input.lower() == "/model":
            models = available_models()
            print("Available models:")
            for i, name in enumerate(models, 1):
                marker = " (current)" if name == model else ""
                print(f"  {i}. {name}{marker}")
            choice = input("Switch to number or name (Enter to keep): ").strip()
            if not choice:
                continue
            if choice.isdigit() and 1 <= int(choice) <= len(models):
                model = models[int(choice) - 1]
            elif choice in models:
                model = choice
            else:
                print("Unknown model.\n")
                continue
            messages.clear()
            print(f"Switched to {model}. Conversation cleared.\n")
            continue

        messages.append({"role": "user", "content": user_input})

        try:
            print("Assistant: ", end="", flush=True)
            stream = chat(model=model, messages=messages, stream=True)
            reply_parts: list[str] = []
            for chunk in stream:
                piece = chunk.message.content or ""
                reply_parts.append(piece)
                print(piece, end="", flush=True)
            print("\n")
            messages.append({"role": "assistant", "content": "".join(reply_parts)})
        except Exception as exc:
            messages.pop()
            print(f"\nError talking to Ollama: {exc}\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Chat with a local Ollama model")
    parser.add_argument(
        "-m",
        "--model",
        default=None,
        help=f"Model name (default: {DEFAULT_MODEL} if installed)",
    )
    args = parser.parse_args()
    model = pick_model(args.model)
    run_chat(model)


if __name__ == "__main__":
    main()
