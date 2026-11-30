"""
Aces, board members, and Dam Cup results moved to the NestJS API (admin modernization slice 9).
Django keeps serving them to the public site but no longer changes them.
"""

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.models import Ace, BoardMember
from damcup.models import DamCup
from register.models import Player


class RecordApisAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.member = User.objects.create_user("member", "member@example.com", "pass")
        self.client.force_authenticate(self.member)
        self.player = Player.objects.create(
            first_name="Ace", last_name="Maker", email="ace@example.com"
        )
        self.ace = Ace.objects.create(season=2026, hole_name="East 7", player=self.player)
        self.board = BoardMember.objects.create(
            player=self.player, role="Treasurer", term_expires=2027
        )
        self.cup = DamCup.objects.create(
            season=2026, good_guys=30, bad_guys=34, site="Edinburgh USA"
        )

    def test_reads_still_work(self):
        for url in ("/api/aces/?season=2026", "/api/board/", "/api/dam-cup/"):
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK, url)
            self.assertEqual(len(response.json()), 1, url)

    def test_refuses_writes_from_a_signed_in_member(self):
        for method, url in (
            ("post", "/api/aces/"),
            ("put", f"/api/aces/{self.ace.id}/"),
            ("delete", f"/api/aces/{self.ace.id}/"),
            ("post", "/api/board/"),
            ("patch", f"/api/board/{self.board.id}/"),
            ("delete", f"/api/board/{self.board.id}/"),
            ("post", "/api/dam-cup/"),
            ("put", f"/api/dam-cup/{self.cup.id}/"),
            ("delete", f"/api/dam-cup/{self.cup.id}/"),
        ):
            response = getattr(self.client, method)(url, {})
            self.assertEqual(
                response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED, f"{method} {url}"
            )
        self.assertEqual(Ace.objects.count(), 1)
        self.assertEqual(BoardMember.objects.count(), 1)
        self.assertEqual(DamCup.objects.count(), 1)


class RecordAdminsAreReadOnlyTestCase(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser("admin", "admin@example.com", "pass")
        self.client.force_login(self.admin)
        self.cup = DamCup.objects.create(
            season=2026, good_guys=30, bad_guys=34, site="Edinburgh USA"
        )

    def test_shows_a_record_without_letting_it_change(self):
        url = f"/admin/damcup/damcup/{self.cup.id}/change/"
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.post(url, {"site": "Elsewhere"}).status_code, 403)
        self.cup.refresh_from_db()
        self.assertEqual(self.cup.site, "Edinburgh USA")

    def test_offers_no_add(self):
        for model in ("core/ace", "core/boardmember", "damcup/damcup"):
            self.assertEqual(self.client.get(f"/admin/{model}/add/").status_code, 403, model)
