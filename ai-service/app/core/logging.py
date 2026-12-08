import logging
import re

SECRET_PATTERNS = [
    re.compile(r"(AIza[0-9A-Za-z\-_]{10,})"),
    re.compile(r"(sk-[0-9A-Za-z\-_]{10,})"),
    re.compile(r"(Bearer\s+[0-9A-Za-z\.\-_]+)", re.IGNORECASE),
]


class RedactingFilter(logging.Filter):
    """Scrubs potential API keys or Bearer tokens from log output."""

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        for pattern in SECRET_PATTERNS:
            msg = pattern.sub("[REDACTED]", msg)
        record.msg = msg
        record.args = ()
        return True


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger("studyforge.ai")
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = logging.Formatter(
            "%(asctime)s | %(levelname)s | %(name)s | %(message)s"
        )
        handler.setFormatter(formatter)
        handler.addFilter(RedactingFilter())
        logger.addHandler(handler)
    logger.setLevel(level)
    return logger
