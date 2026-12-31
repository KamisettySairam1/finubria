"""Custom password validator: any length, at least 1 number and 1 symbol."""

import re

from django.core.exceptions import ValidationError


class NumberAndSymbolValidator:
    """Enforce at least 1 digit (0-9) and 1 symbol (non-alphanumeric, non-space) of any length."""

    def validate(self, password, user=None):
        errors = []
        if not password or not re.search(r"\d", password):
            errors.append("Password must include at least 1 number (0–9).")
        if not password or not re.search(r"[^A-Za-z0-9\s]", password):
            errors.append("Password must include at least 1 symbol (e.g. ! @ # $ % & *).")
        if errors:
            raise ValidationError(errors)

    def get_help_text(self):
        return "Include at least 1 number (0–9) and 1 symbol (e.g. ! @ # $ % & *). Any length is allowed."
