"""
Page content moved to the NestJS API (admin modernization slice 9). Django keeps serving it to
the public site but no longer changes it.
"""

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from content.models import PageContent


class PageContentIsReadOnlyTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.member = User.objects.create_user("member", "member@example.com", "pass")
        self.client.force_authenticate(self.member)
        self.content = PageContent.objects.create(
            key="membership", title="Membership", content="Join today."
        )

    def test_reads_page_content_by_key(self):
        response = self.client.get("/api/page-content/?key=membership")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([c["title"] for c in response.json()], ["Membership"])

    def test_refuses_writes_from_a_signed_in_member(self):
        url = f"/api/page-content/{self.content.id}/"
        for method, path in (("post", "/api/page-content/"), ("put", url), ("delete", url)):
            response = getattr(self.client, method)(path, {"content": "Changed"})
            self.assertEqual(response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED, method)
        self.content.refresh_from_db()
        self.assertEqual(self.content.content, "Join today.")

    def test_admin_offers_no_changes(self):
        admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(admin)
        url = f"/admin/content/pagecontent/{self.content.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"content": "Changed"}).status_code, 403)
        self.assertEqual(self.client.get("/admin/content/pagecontent/add/").status_code, 403)
