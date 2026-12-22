"""Sending the few e-mails Haki sends: the password reset link and the
link that confirms an e-mail address.

Two backends, chosen by settings.mail_backend:
- "log" writes the link to the server log, for development. Prod refuses
  it at startup (app/config.py): whoever reads the logs would get the link.
- "smtp" sends through settings.smtp_host. Locally that is Mailpit from
  compose, which keeps every message and sends none on. A real provider is
  Andrei's choice (it costs money); any that speaks SMTP fits.
"""

import asyncio
import logging
import smtplib
import ssl
from collections.abc import Callable
from email.message import EmailMessage

from fastapi.concurrency import run_in_threadpool

from app.config import settings

logger = logging.getLogger(__name__)

# Only a server on this machine may be spoken to without TLS (Mailpit)
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "mailpit"}
# Of the 40 threads all sync routes share, /health included, how many may wait
# for the mail server at once: a silent one holds each for 10 s or more
SENDS_AT_ONCE = 4
# Mails sending or waiting at once, per pod. Each keeps its request in memory
PENDING_AT_MOST = 100

slots = asyncio.Semaphore(SENDS_AT_ONCE)
pending = 0  # changed only in the event loop, so it needs no lock


def reset_message(to: str, link: str) -> EmailMessage:
    """The reset e-mail. EmailMessage refuses CR or LF in a header, so an
    address can never add headers of its own."""
    message = EmailMessage()
    message["From"] = settings.mail_from
    message["To"] = to
    message["Subject"] = "Reset your Haki password"
    message.set_content(
        "Someone asked to reset the password of your Haki account.\n\n"
        f"To choose a new one, open this link within 30 minutes:\n{link}\n\n"
        "If it was not you, ignore this e-mail: your password stays as it is."
    )
    return message


# (subject, text) by language
VERIFICATION_TEXTS = {
    "en": (
        "Confirm your e-mail address for Haki",
        "A Haki account uses this e-mail address.\n\n"
        "To confirm that it is yours, open this link within 24 hours:\n{link}\n\n"
        "If it is not your account, ignore this e-mail: the address stays "
        "unconfirmed.",
    ),
    "ro": (
        "Confirmă adresa de e-mail pentru Haki",
        "Un cont Haki folosește această adresă de e-mail.\n\n"
        "Ca să confirmi că este a ta, deschide linkul în cel mult 24 de ore:\n"
        "{link}\n\n"
        "Dacă nu este contul tău, ignoră acest e-mail: adresa rămâne neconfirmată.",
    ),
}


def verification_message(to: str, link: str, language: str) -> EmailMessage:
    """The verification e-mail, in English for a language it does not have."""
    subject, text = VERIFICATION_TEXTS.get(language, VERIFICATION_TEXTS["en"])
    message = EmailMessage()
    message["From"] = settings.mail_from
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text.format(link=link))
    return message


class MailServerUnreachable(Exception):
    """No connection to the mail server, so the e-mail surely did not go out.
    After any later error it may have, and must count towards a limit."""


def send(message: EmailMessage) -> None:
    """Send through SMTP, with TLS unless the server is local."""
    host, port = settings.smtp_host, settings.smtp_port
    try:
        connection = smtplib.SMTP(host, port, timeout=10)
    except OSError as exc:  # smtplib's own errors are OSErrors too
        raise MailServerUnreachable from exc
    with connection as smtp:
        if host not in LOCAL_HOSTS:
            smtp.starttls(context=ssl.create_default_context())
        smtp.send_message(message)


async def deliver[**P](
    job: Callable[P, None], *args: P.args, **kwargs: P.kwargs
) -> None:
    """Run `job`, which sends an e-mail, as a background task: after the
    response, so neither a slow nor a broken mail server shows in it.

    At most SENDS_AT_ONCE run at once. One more waits its turn, in the event
    loop and without a thread, so it is late but not lost; past
    PENDING_AT_MOST it is dropped.

    Whatever goes wrong is only logged, by the error's type: its text can
    hold the address. A mail lost because the process was killed meanwhile is
    gone; the user asks again (a normal stop waits for running tasks, but
    Kubernetes only for 30 s).
    """
    global pending
    if pending >= PENDING_AT_MOST:
        logger.error("An e-mail was not sent: %d are waiting already", pending)
        return
    pending += 1
    try:
        async with slots:
            await run_in_threadpool(job, *args, **kwargs)
    except Exception as exc:
        logger.error("An e-mail was not sent: %s", type(exc).__name__)
    finally:
        pending -= 1


def send_password_reset(to: str, link: str) -> None:
    """Send the reset link to `to`, which must be the address stored for the
    account, never one taken from a request."""
    if settings.mail_backend == "log":
        # Development only (prod refuses this backend): the link, not the
        # address, so a log holds no personal data beyond what it must
        logger.warning("Password reset link (log backend): %s", link)
        return
    send(reset_message(to, link))


def send_verification(to: str, link: str, language: str) -> None:
    """Send the verification link to `to`, the address stored for the account,
    like send_password_reset."""
    if settings.mail_backend == "log":
        logger.warning("E-mail verification link (log backend): %s", link)
        return
    send(verification_message(to, link, language))
