import getpass
import sqlite3
import sys
import warnings

from argon2.exceptions import HashingError
from pydantic import ValidationError

from backend.main import (
    BLANK_PASSWORD_MESSAGE,
    INVALID_EMAIL_MESSAGE,
    EmailAlreadyRegisteredError,
    RegistrationRequest,
    create_account,
    validate_account_email,
)


def main(argv: list[str] | None = None) -> int:
    arguments = sys.argv[1:] if argv is None else argv
    if len(arguments) != 1 or arguments[0].startswith("-"):
        print("Usage: python -m backend.create_admin <email>", file=sys.stderr)
        return 2

    try:
        email = validate_account_email(arguments[0])
    except ValueError:
        print(INVALID_EMAIL_MESSAGE, file=sys.stderr)
        return 2

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("Admin password: ")
    except (EOFError, KeyboardInterrupt, OSError, getpass.GetPassWarning):
        print("Could not read a password without echoing it.", file=sys.stderr)
        return 1

    try:
        create_account(RegistrationRequest(email=email, password=password), role="admin")
    except EmailAlreadyRegisteredError:
        print("Email already registered.", file=sys.stderr)
        return 1
    except ValidationError:
        print(BLANK_PASSWORD_MESSAGE, file=sys.stderr)
        return 2
    except (sqlite3.Error, HashingError, ValueError):
        print("Could not create the admin account.", file=sys.stderr)
        return 1

    print("Admin account created.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
