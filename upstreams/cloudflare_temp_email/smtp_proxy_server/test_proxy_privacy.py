import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from aiosmtpd.smtp import LoginPassword
from twisted.internet.testing import StringTransport

from imap_server import SimpleIMAPServer
from smtp_server import CustomSMTPHandler


class ProxyPrivacyTests(unittest.IsolatedAsyncioTestCase):
    def test_imap_does_not_log_wire_data(self):
        server = SimpleIMAPServer()
        transport = StringTransport()
        with self.assertNoLogs("imap_server", level="DEBUG"):
            server.makeConnection(transport)
            self.addCleanup(server.setTimeout, None)
            server.dataReceived(b"a CAPABILITY\r\nb NOOP\r\n")
            server.sendLine(b"* OK synthetic-private-content")
        self.assertIn(b"a OK", transport.value())
        self.assertIn(b"b OK", transport.value())
        self.assertIn(b"synthetic-private-content", transport.value())

    async def test_smtp_preserves_delivery_but_not_private_data_in_errors(self):
        session = SimpleNamespace(auth_data=LoginPassword(b"user", b"private-token"))
        envelope = SimpleNamespace(
            mail_from="from@example.test", rcpt_tos=["to@example.test"],
            content="From: from@example.test\r\nTo: to@example.test\r\n"
                    "Subject: private-subject\r\n\r\nprivate-content",
        )
        handler = CustomSMTPHandler()
        with patch("smtp_server.httpx.post") as post:
            post.return_value = SimpleNamespace(status_code=502, text="private-response")
            with self.assertLogs("smtp_server", level="DEBUG") as captured:
                reply = await handler.handle_DATA(None, session, envelope)
            self.assertTrue(reply.startswith("500 "))
            self.assertIn("502", "".join(captured.output))
            self.assertNotRegex(reply + "".join(captured.output), r"private-|example\.test")
            self.assertEqual(post.call_args.kwargs["json"]["content"], "private-content")
            post.return_value = SimpleNamespace(status_code=200)
            self.assertEqual(await handler.handle_DATA(None, session, envelope), "250 OK")
            post.side_effect = httpx.ConnectError("private-connection-details")
            with self.assertLogs("smtp_server", level="ERROR") as captured:
                reply = await handler.handle_DATA(None, session, envelope)
            self.assertTrue(reply.startswith("500 "))
            self.assertNotIn("private-", reply + "".join(captured.output))

    def test_smtp_rejected_auth_data_is_not_logged(self):
        with self.assertLogs("smtp_server", level="WARNING") as captured:
            result = CustomSMTPHandler().authenticator(None, None, None, "PLAIN", b"private-auth")
        self.assertFalse(result.success)
        self.assertNotIn("private-auth", "".join(captured.output))
