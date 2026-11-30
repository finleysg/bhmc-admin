from rest_framework import viewsets

from .models import Policy
from .serializers import PolicySerializer


class PolicyViewSet(viewsets.ReadOnlyModelViewSet):
    """Read only: policies are maintained through the NestJS API."""

    serializer_class = PolicySerializer

    def get_queryset(self):
        queryset = Policy.objects.all()
        policy_type = self.request.query_params.get("policy_type", None)
        if policy_type is not None:
            queryset = queryset.filter(policy_type=policy_type)
        return queryset
