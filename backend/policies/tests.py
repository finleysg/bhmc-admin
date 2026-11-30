"""
Policies moved to the NestJS API (admin modernization slice 9). Django keeps serving them
to the public site but no longer changes them.
"""

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from policies.models import Policy


class PoliciesAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.member = User.objects.create_user("member", "member@example.com", "pass")
        self.client.force_authenticate(self.member)
        self.policy = Policy.objects.create(policy_type="R", title="OB", description="White stakes")

    def test_reads_policies_by_type(self):
        response = self.client.get("/api/policies/?policy_type=R")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.json()), 1)

    def test_refuses_writes_from_a_signed_in_member(self):
        url = f"/api/policies/{self.policy.id}/"
        for method, path in (("post", "/api/policies/"), ("put", url), ("delete", url)):
            response = getattr(self.client, method)(path, {"title": "Changed"})
            self.assertEqual(response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED, method)
        self.policy.refresh_from_db()
        self.assertEqual(self.policy.title, "OB")

    def test_admin_offers_no_changes(self):
        admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(admin)
        url = f"/admin/policies/policy/{self.policy.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"title": "Changed"}).status_code, 403)
        self.assertEqual(self.client.get("/admin/policies/policy/add/").status_code, 403)
