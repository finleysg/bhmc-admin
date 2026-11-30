"""
Documents, club documents, photos, and tags moved to the NestJS API (admin modernization
slice 9). Django keeps serving them to the public site but no longer changes them.
"""

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from content.models import Tag
from documents.models import Document, Photo, StaticDocument


class DocumentApisAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.member = User.objects.create_user("member", "member@example.com", "pass")
        self.client.force_authenticate(self.member)
        self.document = Document.objects.create(
            title="Bylaws", document_type="O", year=2026, file="documents/2026/bylaws.pdf"
        )
        self.photo = Photo.objects.create(
            year=2026, caption="Opener", raw_image="photos/2026/opener.jpg"
        )
        self.static = StaticDocument.objects.create(code="BYLAW", document=self.document)
        self.tag = Tag.objects.create(name="Opener")

    def test_reads_still_work(self):
        for url in (
            "/api/documents/",
            f"/api/documents/{self.document.id}/",
            "/api/static-documents/?code=BYLAW",
            "/api/club-document-codes/",
            "/api/tags/",
        ):
            self.assertEqual(self.client.get(url).status_code, status.HTTP_200_OK, url)

    def test_refuses_writes_from_a_signed_in_member(self):
        for method, url in (
            ("post", "/api/documents/"),
            ("put", f"/api/documents/{self.document.id}/"),
            ("delete", f"/api/documents/{self.document.id}/"),
            ("post", "/api/photos/"),
            ("patch", f"/api/photos/{self.photo.id}/"),
            ("delete", f"/api/photos/{self.photo.id}/"),
            ("post", "/api/static-documents/"),
            ("put", f"/api/static-documents/{self.static.id}/"),
            ("delete", f"/api/static-documents/{self.static.id}/"),
            ("post", "/api/tags/"),
            ("put", f"/api/tags/{self.tag.id}/"),
            ("delete", f"/api/tags/{self.tag.id}/"),
        ):
            response = getattr(self.client, method)(url, {})
            self.assertEqual(
                response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED, f"{method} {url}"
            )
        self.assertTrue(Document.objects.filter(pk=self.document.id).exists())
        self.assertTrue(Photo.objects.filter(pk=self.photo.id).exists())
        self.assertTrue(StaticDocument.objects.filter(pk=self.static.id).exists())
        self.assertTrue(Tag.objects.filter(pk=self.tag.id).exists())


class DocumentAdminsAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(self.admin)
        self.document = Document.objects.create(
            title="Bylaws", document_type="O", year=2026, file="documents/2026/bylaws.pdf"
        )
        self.tag = Tag.objects.create(name="Opener")

    def test_shows_records_without_letting_them_change(self):
        url = f"/admin/documents/document/{self.document.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"title": "Renamed"}).status_code, 403)
        self.document.refresh_from_db()
        self.assertEqual(self.document.title, "Bylaws")

    def test_offers_no_add(self):
        for model in (
            "documents/document",
            "documents/photo",
            "documents/staticdocument",
            "documents/clubdocumentcode",
            "content/tag",
        ):
            self.assertEqual(self.client.get(f"/admin/{model}/add/").status_code, 403, model)
