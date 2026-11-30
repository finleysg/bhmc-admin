from django.contrib import admin
from django.db import models
from pagedown.widgets import AdminPagedownWidget

from core.admin_mixins import ReadOnlyAdminMixin

from .models import PageContent, Tag


class PageContentAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    fields = [
        "key",
        "title",
        "content",
    ]
    list_display = [
        "key",
        "title",
    ]
    list_filter = ("key",)
    save_on_top = True
    formfield_overrides = {
        models.TextField: {"widget": AdminPagedownWidget},
    }


class TagAdmin(ReadOnlyAdminMixin, admin.ModelAdmin):
    fields = [
        "name",
    ]
    list_display = [
        "name",
    ]


admin.site.register(PageContent, PageContentAdmin)
admin.site.register(Tag, TagAdmin)
