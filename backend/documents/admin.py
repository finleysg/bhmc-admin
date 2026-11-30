from django.contrib import admin
from django.utils.safestring import mark_safe

from core.admin_mixins import ReadOnlyAdminMixin

from .models import ClubDocumentCode, Document, Photo, PhotoTag, StaticDocument


class PhotoTagInline(ReadOnlyAdminMixin, admin.TabularInline):
    model = PhotoTag
    can_delete = True
    extra = 0


class DocumentAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    fields = [
        "year",
        "event",
        "title",
        "document_type",
        "file",
        "created_by",
        "last_update",
    ]
    readonly_fields = (
        "created_by",
        "last_update",
    )
    exclude = ("tags",)
    list_display = [
        "year",
        "title",
        "event",
        "document_type",
        "last_update",
    ]
    list_filter = (
        "year",
        "document_type",
    )
    save_on_top = True

    def save_model(self, request, obj, form, change):
        if not change:
            obj.created_by = request.user
        obj.save()


class PhotoAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    fields = [
        "year",
        "caption",
        "raw_image",
        "created_by",
        "last_update",
    ]
    readonly_fields = (
        "image_preview",
        "created_by",
        "last_update",
    )
    inlines = [
        PhotoTagInline,
    ]
    list_display = [
        "year",
        "caption",
        "image_preview",
        "created_by",
        "last_update",
    ]
    list_filter = ("year",)
    save_on_top = True

    def save_model(self, request, obj, form, change):
        if not change:
            obj.created_by = request.user
        obj.save()

    def image_preview(self, obj):
        return mark_safe(f'<img src="{obj.raw_image.url}" width="200" />')


class StaticDocumentAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    fields = [
        "code",
        "document",
    ]
    list_display = [
        "code",
        "document",
    ]
    save_on_top = True


class ClubDocumentCodeAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    list_display = ["code", "display_name", "location"]
    search_fields = ["code", "display_name"]


admin.site.register(ClubDocumentCode, ClubDocumentCodeAdmin)
admin.site.register(Document, DocumentAdmin)
admin.site.register(Photo, PhotoAdmin)
admin.site.register(StaticDocument, StaticDocumentAdmin)
