"""
Contact messages are read on the admin site (NestJS API, admin modernization slice 9). The
public contact form still posts here; the Django admin only shows them.
"""

from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from messaging.models import ContactMessage


class ContactMessagesTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_contact_form_saves_and_sends_the_message(self):
        response = self.client.post(
            "/api/contact/",
            {"full_name": "A Golfer", "email": "golfer@example.com", "message_text": "Hello"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ContactMessage.objects.get().full_name, "A Golfer")
        self.assertEqual(len(mail.outbox), 1)

    def test_admin_offers_no_changes(self):
        message = ContactMessage.objects.create(
            full_name="A Golfer", email="golfer@example.com", message_text="Hello"
        )
        admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(admin)
        url = f"/admin/messaging/contactmessage/{message.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"full_name": "Changed"}).status_code, 403)
        self.assertEqual(self.client.get("/admin/messaging/contactmessage/add/").status_code, 403)
