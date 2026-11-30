"""
Announcements are maintained and contact messages are read on the admin site (NestJS API).
Django keeps serving current announcements to the public site and taking contact form posts,
but no longer changes announcements; its admin only shows both.
"""

from datetime import timedelta

from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from messaging.models import Announcement, ContactMessage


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


class AnnouncementsAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        now = timezone.now()
        self.current = Announcement.objects.create(
            title="Current",
            text="Now",
            starts=now - timedelta(days=1),
            expires=now + timedelta(days=1),
        )
        Announcement.objects.create(
            title="Expired",
            text="Then",
            starts=now - timedelta(days=9),
            expires=now - timedelta(days=2),
        )

    def test_public_site_reads_current_announcements(self):
        response = self.client.get("/api/news/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([a["title"] for a in response.json()], ["Current"])

    def test_refuses_writes_from_a_signed_in_member(self):
        member = User.objects.create_user("member", "member@example.com", "pass")
        self.client.force_authenticate(member)
        url = f"/api/news/{self.current.id}/"
        for method, path in (("post", "/api/news/"), ("put", url), ("patch", url), ("delete", url)):
            response = getattr(self.client, method)(path, {"title": "Changed"})
            self.assertEqual(response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED, method)
        self.current.refresh_from_db()
        self.assertEqual(self.current.title, "Current")
        self.assertEqual(Announcement.objects.count(), 2)

    def test_admin_offers_no_changes(self):
        admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(admin)
        url = f"/admin/messaging/announcement/{self.current.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"title": "Changed"}).status_code, 403)
        self.assertEqual(self.client.get("/admin/messaging/announcement/add/").status_code, 403)
