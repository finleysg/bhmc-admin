from django.conf import settings
from django.db import models
from django.db.models import CASCADE, DO_NOTHING, PROTECT

from events.models import Event
from register.models import Player


class BoardMember(models.Model):
    player = models.ForeignKey(verbose_name="Player", to=Player, on_delete=DO_NOTHING)
    role = models.CharField(verbose_name="Role", max_length=40)
    term_expires = models.IntegerField(verbose_name="Member thru")

    def __str__(self):
        return f"{self.player.first_name} {self.player.last_name} ({self.role})"


class MajorChampion(models.Model):
    season = models.IntegerField(verbose_name="Season")
    event = models.ForeignKey(
        verbose_name="Event", to=Event, null=True, blank=True, on_delete=DO_NOTHING
    )
    event_name = models.CharField(verbose_name="Event name", max_length=60)
    flight = models.CharField(verbose_name="Flight", max_length=30)
    player = models.ForeignKey(verbose_name="Player", to=Player, on_delete=DO_NOTHING)
    score = models.IntegerField(verbose_name="Score", default=0)
    is_net = models.BooleanField(verbose_name="Is net score", default=False)
    team_id = models.CharField(verbose_name="Team Id", max_length=8, null=True, blank=True)

    def __str__(self):
        return f"{self.season} {self.event_name} - {self.player.last_name}"


class LowScore(models.Model):
    season = models.IntegerField(verbose_name="Season")
    course_name = models.CharField(verbose_name="Course", max_length=40)
    player = models.ForeignKey(verbose_name="Player", to=Player, on_delete=DO_NOTHING)
    score = models.IntegerField(verbose_name="Score", default=0)
    is_net = models.BooleanField(verbose_name="Is net score", default=False)

    def __str__(self):
        return f"{self.season} {self.course_name} - {self.player.last_name}"


class Ace(models.Model):
    season = models.IntegerField(verbose_name="Season")
    hole_name = models.CharField(verbose_name="Hole", max_length=30)
    player = models.ForeignKey(verbose_name="Player", to=Player, on_delete=DO_NOTHING)
    shot_date = models.DateField(verbose_name="Date", null=True)

    def __str__(self):
        return f"{self.season} {self.hole_name} - {self.player.last_name}"


class SeasonSettings(models.Model):
    season = models.IntegerField(verbose_name="Season")
    is_active = models.BooleanField(verbose_name="Is Active", default=False)
    member_event = models.ForeignKey(
        verbose_name="Membership Event", to=Event, related_name="member_event", on_delete=DO_NOTHING
    )
    match_play_event = models.ForeignKey(
        verbose_name="Match Play Event",
        to=Event,
        related_name="match_play_event",
        on_delete=DO_NOTHING,
    )

    def __str__(self):
        """
        Provide a human-readable label for the season indicating whether it is active.

        Returns:
            label (str): The season followed by "Active" if is_active is True, otherwise "Inactive".
        """
        return "{} ({})".format(self.season, "Active" if self.is_active else "Inactive")


class GolfGeniusIntegrationLog(models.Model):
    event = models.ForeignKey(
        verbose_name="Event", to=Event, related_name="integration_logs", on_delete=DO_NOTHING
    )
    action_name = models.CharField(verbose_name="Action Name", max_length=20)
    action_date = models.DateTimeField(verbose_name="Date", auto_now_add=True)
    is_successful = models.BooleanField(verbose_name="Action Completed Successfully")
    details = models.TextField(verbose_name="Serialized Details", null=True, blank=True)
    # Background jobs (roster export, imports) write their row as "running" when they start,
    # keep `progress` current while they work, and finish it as "complete" or "error".
    # Rows written in one step (sync event, close event) are created finished.
    run_id = models.CharField(
        verbose_name="Run ID", max_length=36, null=True, blank=True, unique=True
    )
    status = models.CharField(verbose_name="Status", max_length=10, default="complete")
    progress = models.JSONField(verbose_name="Progress", null=True, blank=True)
    finished_at = models.DateTimeField(verbose_name="Finished", null=True, blank=True)

    def __str__(self):
        """
        Return a human-readable representation of the integration log.

        Returns:
            str: A string in the format "Event {event_id} ({action_name} - {action_date})".
        """
        return f"Event {self.event.id} ({self.action_name} - {self.action_date})"


class AdminAuditEntry(models.Model):
    """
    One administrative change, written by the NestJS API in the same transaction as the
    change itself. `changes` holds {field: {"before": ..., "after": ...}} for changed
    fields only. Entries are never updated or deleted.
    """

    CLIENT_CHOICES = (("ui", "Admin UI"), ("cli", "CLI"), ("mcp", "MCP"))

    created_at = models.DateTimeField(verbose_name="When", auto_now_add=True)
    actor = models.ForeignKey(verbose_name="Who", to=settings.AUTH_USER_MODEL, on_delete=DO_NOTHING)
    client = models.CharField(verbose_name="Client", max_length=3, choices=CLIENT_CHOICES)
    operation = models.CharField(verbose_name="Operation", max_length=60)
    entity_type = models.CharField(verbose_name="Entity type", max_length=30)
    entity_id = models.IntegerField(verbose_name="Entity id")
    event = models.ForeignKey(
        verbose_name="Event", to=Event, null=True, blank=True, on_delete=DO_NOTHING
    )
    changes = models.JSONField(verbose_name="Changes")

    class Meta:
        indexes = [
            models.Index(fields=["entity_type", "entity_id"], name="audit_entity_idx"),
            models.Index(fields=["created_at"], name="audit_created_idx"),
        ]

    def __str__(self):
        return f"{self.created_at} {self.operation} {self.entity_type}:{self.entity_id}"


class AdminSetting(models.Model):
    """
    An operational setting edited in the admin (alert lead times, thresholds, recipients).
    Keys, types, and defaults are defined in the NestJS API; a key with no row uses its default.
    """

    key = models.CharField(verbose_name="Key", max_length=60, unique=True)
    value = models.JSONField(verbose_name="Value")
    updated_by = models.ForeignKey(
        verbose_name="Updated by", to=settings.AUTH_USER_MODEL, on_delete=DO_NOTHING
    )
    updated_at = models.DateTimeField(verbose_name="Updated at")

    def __str__(self):
        return self.key


class ReadinessDismissal(models.Model):
    """
    A readiness warning an Event Admin has accepted for one event, written by the NestJS API.
    `code` names the check and `subject` what it is about within the event (for example a fee
    type id), or "" when the check has one finding per event. Blocking findings are never
    dismissed.
    """

    event = models.ForeignKey(verbose_name="Event", to=Event, on_delete=CASCADE)
    code = models.CharField(verbose_name="Check", max_length=40)
    subject = models.CharField(verbose_name="Subject", max_length=60, blank=True, default="")
    dismissed_by = models.ForeignKey(
        verbose_name="Dismissed by", to=settings.AUTH_USER_MODEL, on_delete=DO_NOTHING
    )
    dismissed_at = models.DateTimeField(verbose_name="Dismissed at")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["event", "code", "subject"], name="readiness_dismissal_unique"
            )
        ]

    def __str__(self):
        return f"{self.event_id} {self.code} {self.subject}"


class PayoutSnooze(models.Model):
    """
    Reminders about an event's unsettled credit or cash payouts, put off until a date for
    everyone who gets them. Written by the NestJS API, and removed when the payouts are settled.
    """

    event = models.ForeignKey(verbose_name="Event", to=Event, on_delete=CASCADE)
    payout_type = models.CharField(verbose_name="Payout type", max_length=10)
    remind_on = models.DateField(verbose_name="Remind on")
    snoozed_by = models.ForeignKey(
        verbose_name="Snoozed by", to=settings.AUTH_USER_MODEL, on_delete=DO_NOTHING
    )
    snoozed_at = models.DateTimeField(verbose_name="Snoozed at")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["event", "payout_type"], name="payout_snooze_unique")
        ]

    def __str__(self):
        return f"{self.event_id} {self.payout_type} until {self.remind_on}"


class AlertSubscription(models.Model):
    """
    An alert email an admin has opted in to. Written by the NestJS API, which defines the
    alerts. No row means the admin doesn't get that alert.
    """

    user = models.ForeignKey(verbose_name="User", to=settings.AUTH_USER_MODEL, on_delete=CASCADE)
    alert = models.CharField(verbose_name="Alert", max_length=40)
    subscribed_at = models.DateTimeField(verbose_name="Subscribed at")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "alert"], name="alert_subscription_unique")
        ]

    def __str__(self):
        return f"{self.user_id} {self.alert}"


class OAuthClient(models.Model):
    """
    An OAuth client (an MCP client such as claude.ai or Claude Code) registered with the
    NestJS API through dynamic client registration. Written only by the NestJS API.
    """

    client_id = models.CharField(verbose_name="Client id", max_length=64, unique=True)
    client_name = models.CharField(verbose_name="Name", max_length=200, blank=True, default="")
    redirect_uris = models.JSONField(verbose_name="Redirect URIs")
    created_at = models.DateTimeField(verbose_name="Created at")

    def __str__(self):
        return self.client_name or self.client_id


class OAuthAuthorizationCode(models.Model):
    """A single-use OAuth authorization code (stored hashed), issued after sign-in."""

    code_hash = models.CharField(verbose_name="Code hash", max_length=64, unique=True)
    client = models.ForeignKey(verbose_name="Client", to=OAuthClient, on_delete=CASCADE)
    user = models.ForeignKey(verbose_name="User", to=settings.AUTH_USER_MODEL, on_delete=CASCADE)
    code_challenge = models.CharField(verbose_name="Code challenge", max_length=128)
    redirect_uri = models.CharField(verbose_name="Redirect URI", max_length=500)
    resource = models.CharField(verbose_name="Resource", max_length=500, blank=True, default="")
    expires_at = models.DateTimeField(verbose_name="Expires at")
    used_at = models.DateTimeField(verbose_name="Used at", null=True, blank=True)

    def __str__(self):
        return f"{self.client_id} {self.user_id} {self.expires_at}"


class OAuthToken(models.Model):
    """
    An OAuth access/refresh token pair (stored hashed) issued by the NestJS API. Refreshing
    revokes the pair and issues a new one in the same family; presenting a revoked refresh
    token revokes the whole family.
    """

    access_token_hash = models.CharField(
        verbose_name="Access token hash", max_length=64, unique=True
    )
    refresh_token_hash = models.CharField(
        verbose_name="Refresh token hash", max_length=64, unique=True
    )
    client = models.ForeignKey(verbose_name="Client", to=OAuthClient, on_delete=CASCADE)
    user = models.ForeignKey(verbose_name="User", to=settings.AUTH_USER_MODEL, on_delete=CASCADE)
    family_id = models.CharField(verbose_name="Family", max_length=36, db_index=True)
    resource = models.CharField(verbose_name="Resource", max_length=500, blank=True, default="")
    access_expires_at = models.DateTimeField(verbose_name="Access expires at")
    refresh_expires_at = models.DateTimeField(verbose_name="Refresh expires at")
    created_at = models.DateTimeField(verbose_name="Created at")
    last_used_at = models.DateTimeField(verbose_name="Last used at", null=True, blank=True)
    revoked_at = models.DateTimeField(verbose_name="Revoked at", null=True, blank=True)

    def __str__(self):
        return f"{self.client_id} {self.user_id} {self.created_at}"


# Document Library (docs/adr/0007-document-library.md). Written only by the NestJS API, which
# holds the rules (visibility, unique names, Trash); not registered in Django admin. Files live
# in a private S3 bucket under `storage_key`.


class LibraryFolder(models.Model):
    """A folder, nested at most 4 levels. `restricted` limits it (and below) to its roles."""

    name = models.CharField(verbose_name="Name", max_length=200)
    parent = models.ForeignKey(
        verbose_name="Parent", to="self", null=True, blank=True, on_delete=PROTECT
    )
    restricted = models.BooleanField(verbose_name="Restricted", default=False)
    created_by = models.ForeignKey(
        verbose_name="Created by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    created_at = models.DateTimeField(verbose_name="Created at")
    deleted_at = models.DateTimeField(verbose_name="Deleted at", null=True, blank=True)
    deleted_by = models.ForeignKey(
        verbose_name="Deleted by",
        to=settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    deleted_batch_id = models.CharField(
        verbose_name="Deleted batch", max_length=36, null=True, blank=True, db_index=True
    )

    def __str__(self):
        return self.name


class LibraryFolderRole(models.Model):
    """An admin role (Django group) whose board members may see a restricted folder."""

    folder = models.ForeignKey(verbose_name="Folder", to=LibraryFolder, on_delete=CASCADE)
    group = models.ForeignKey(verbose_name="Role", to="auth.Group", on_delete=CASCADE)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["folder", "group"], name="library_folder_role_unique")
        ]


class LibraryFile(models.Model):
    """A file. A null folder is the library root. Names are unique per folder outside Trash."""

    folder = models.ForeignKey(
        verbose_name="Folder", to=LibraryFolder, null=True, blank=True, on_delete=PROTECT
    )
    name = models.CharField(verbose_name="Name", max_length=255)
    current_version = models.ForeignKey(
        verbose_name="Current version",
        to="LibraryFileVersion",
        null=True,
        blank=True,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    created_by = models.ForeignKey(
        verbose_name="Created by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    created_at = models.DateTimeField(verbose_name="Created at")
    updated_by = models.ForeignKey(
        verbose_name="Updated by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    updated_at = models.DateTimeField(verbose_name="Updated at")
    deleted_at = models.DateTimeField(verbose_name="Deleted at", null=True, blank=True)
    deleted_by = models.ForeignKey(
        verbose_name="Deleted by",
        to=settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    deleted_batch_id = models.CharField(
        verbose_name="Deleted batch", max_length=36, null=True, blank=True, db_index=True
    )

    def __str__(self):
        return self.name


class LibraryFileVersion(models.Model):
    """One uploaded version of a file. Versions are never deleted."""

    file = models.ForeignKey(verbose_name="File", to=LibraryFile, on_delete=CASCADE)
    version = models.PositiveIntegerField(verbose_name="Version")
    storage_key = models.CharField(verbose_name="Storage key", max_length=100, db_index=True)
    original_filename = models.CharField(verbose_name="Original filename", max_length=255)
    content_type = models.CharField(verbose_name="Content type", max_length=100)
    size = models.PositiveIntegerField(verbose_name="Size")
    sha256 = models.CharField(verbose_name="SHA-256", max_length=64)
    uploaded_by = models.ForeignKey(
        verbose_name="Uploaded by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    uploaded_at = models.DateTimeField(verbose_name="Uploaded at")
    restored_from_version = models.ForeignKey(
        verbose_name="Restored from",
        to="self",
        null=True,
        blank=True,
        on_delete=DO_NOTHING,
        related_name="+",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["file", "version"], name="library_file_version_unique")
        ]

    def __str__(self):
        return f"{self.file_id} v{self.version}"


class LibraryFileText(models.Model):
    """Text extracted from a version, for full-text search (MEDIUMTEXT, about 1 MB at most)."""

    version = models.OneToOneField(verbose_name="Version", to=LibraryFileVersion, on_delete=CASCADE)
    body = models.TextField(verbose_name="Body")


class LibraryTag(models.Model):
    """A free-form tag. Names are unique without regard to case."""

    name = models.CharField(
        verbose_name="Name", max_length=60, unique=True, db_collation="utf8mb4_0900_ai_ci"
    )
    created_by = models.ForeignKey(
        verbose_name="Created by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    created_at = models.DateTimeField(verbose_name="Created at")

    def __str__(self):
        return self.name


class LibraryFileTag(models.Model):
    file = models.ForeignKey(verbose_name="File", to=LibraryFile, on_delete=CASCADE)
    tag = models.ForeignKey(verbose_name="Tag", to=LibraryTag, on_delete=CASCADE)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["file", "tag"], name="library_file_tag_unique")
        ]


class LibraryPublication(models.Model):
    """
    A library file published to the public site. The bucket stays private: the API's public route
    redirects to a short-lived signed link to the file's current version (ADR 0007, amended).
    """

    file = models.OneToOneField(
        verbose_name="File", to=LibraryFile, on_delete=CASCADE, related_name="publication"
    )
    event = models.ForeignKey(
        verbose_name="Event", to=Event, null=True, blank=True, on_delete=DO_NOTHING
    )
    # The public document types (documents.Document): T tee times, L flights, R results, ...
    document_type = models.CharField(verbose_name="Document type", max_length=1)
    title = models.CharField(verbose_name="Title", max_length=120)
    published_by = models.ForeignKey(
        verbose_name="Published by",
        to=settings.AUTH_USER_MODEL,
        on_delete=DO_NOTHING,
        related_name="+",
    )
    published_at = models.DateTimeField(verbose_name="Published at")

    def __str__(self):
        return self.title
