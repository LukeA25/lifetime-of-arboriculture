"""Set one local dashboard login using a hidden password prompt."""
import getpass
import hashlib
import secrets
import tempfile
from pathlib import Path


def main():
    email = input("Admin email: ").strip().lower()
    password = getpass.getpass("New password: ")
    if not email or not password or password != getpass.getpass("Repeat password: "):
        raise SystemExit("Missing email or passwords do not match. Nothing changed.")
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt),
                            n=32768, r=8, p=1, maxmem=67108864).hex()
    env = Path(__file__).with_name(".env")
    lines = env.read_text().splitlines() if env.exists() else []
    with tempfile.NamedTemporaryFile(mode="w", dir=env.parent, prefix=".env.", delete=False) as out:
        for line in lines:
            if line.partition("=")[0].strip() not in {"ADMIN_EMAIL", "ADMIN_HASH"}:
                print(line, file=out)
        print(f"ADMIN_EMAIL={email}\nADMIN_HASH={salt}:{digest}", file=out)
    Path(out.name).replace(env)
    print("Login saved. Restart the server.")


if __name__ == "__main__":
    main()
