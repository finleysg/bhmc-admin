from rest_framework import serializers

from events.models import Event

from .models import ClubDocumentCode, Document, Photo, PhotoTag, StaticDocument


class DocumentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = (
            "id",
            "name",
            "event_type",
        )


class PhotoTagSerializer(serializers.ModelSerializer):
    tag = serializers.CharField(source="tag.name")

    class Meta:
        model = PhotoTag
        fields = (
            "id",
            "tag",
        )


class DocumentSerializer(serializers.ModelSerializer):
    # event = DocumentEventSerializer(required=False)
    event_type = serializers.ReadOnlyField(source="event.event_type")
    created_by = serializers.CharField(read_only=True)
    last_update = serializers.DateTimeField(read_only=True)

    class Meta:
        model = Document
        fields = (
            "id",
            "year",
            "title",
            "document_type",
            "file",
            "event",
            "event_type",
            "created_by",
            "last_update",
        )


class PhotoSerializer(serializers.ModelSerializer):
    mobile_url = serializers.ReadOnlyField(source="mobile_image.url")
    web_url = serializers.ReadOnlyField(source="web_image.url")
    image_url = serializers.ReadOnlyField(source="raw_image.url")
    tags = PhotoTagSerializer(many=True, required=False)
    created_by = serializers.CharField(read_only=True)
    last_update = serializers.DateTimeField(read_only=True)

    class Meta:
        model = Photo
        fields = (
            "id",
            "year",
            "caption",
            "mobile_url",
            "web_url",
            "image_url",
            "raw_image",
            "player_id",
            "created_by",
            "last_update",
            "tags",
        )


class ClubDocumentCodeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClubDocumentCode
        fields = (
            "id",
            "code",
            "display_name",
            "location",
        )


class StaticDocumentSerializer(serializers.ModelSerializer):
    document = DocumentSerializer(read_only=True)

    class Meta:
        model = StaticDocument
        fields = (
            "id",
            "code",
            "document",
        )
