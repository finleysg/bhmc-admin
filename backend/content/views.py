from rest_framework import permissions, viewsets
from rest_framework.decorators import permission_classes

from .models import PageContent, Tag
from .serializers import PageContentSerializer, TagSerializer


class PageContentViewSet(viewsets.ReadOnlyModelViewSet):
    """Read only: page content is maintained through the NestJS API."""

    serializer_class = PageContentSerializer

    def get_queryset(self):
        queryset = PageContent.objects.all()
        key = self.request.query_params.get("key", None)

        if key is not None:
            queryset = queryset.filter(key=key)

        return queryset


@permission_classes((permissions.IsAuthenticatedOrReadOnly,))
class TagViewSet(viewsets.ReadOnlyModelViewSet):
    """Read only: tags are maintained through the NestJS API."""

    serializer_class = TagSerializer

    def get_queryset(self):
        queryset = Tag.objects.all()
        pattern = self.request.query_params.get("pattern", None)

        if pattern is not None:
            queryset = queryset.filter(name__icontains=pattern)

        return queryset
