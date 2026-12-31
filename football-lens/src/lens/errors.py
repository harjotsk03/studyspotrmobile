"""Errors raised when a source cannot supply usable data."""


class SourceUnavailable(RuntimeError):
    """A source responded, but the body cannot be used as match data."""


class MissingCredential(RuntimeError):
    """A source requires a secret that is not configured."""
