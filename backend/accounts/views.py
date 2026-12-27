from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView
from .models import UserProfile
from .seed import seed_demo_data_for_user
from .serializers import (
    RegisterSerializer,
    SplitSmartTokenObtainPairSerializer,
    UserProfileSerializer,
)


class RegisterView(APIView):
    permission_classes = (permissions.AllowAny,)

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        refresh = RefreshToken.for_user(user)
        return Response(
            {
                'access': str(refresh.access_token),
                'refresh': str(refresh),
                'user': UserProfileSerializer(user.profile).data,
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(TokenObtainPairView):
    permission_classes = (permissions.AllowAny,)
    serializer_class = SplitSmartTokenObtainPairSerializer


class LogoutView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        # Automatically disconnect Splitwise OAuth and clear synced Splitwise data on logout
        from splitwise.models import SplitwiseConnection
        from splitwise.services import clear_synced_splitwise_data

        clear_synced_splitwise_data(request.user)
        conn = SplitwiseConnection.objects.filter(user=request.user).first()
        if conn:
            conn.clear_tokens()
            conn.status = 'not_connected'
            conn.splitwise_user_id = ''
            conn.splitwise_email = ''
            conn.display_label = 'Splitwise Account'
            conn.last_error = ''
            conn.is_simulated = False
            conn.save()

        refresh_token = request.data.get('refresh')
        if not refresh_token:
            return Response(
                {'detail': 'Refresh token is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
        except Exception:
            return Response(
                {'detail': 'Invalid or expired refresh token.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({'detail': 'Logged out successfully.'}, status=status.HTTP_200_OK)


class ProfileView(generics.RetrieveUpdateAPIView):
    serializer_class = UserProfileSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_object(self):
        profile, _ = UserProfile.objects.get_or_create(
            user=self.request.user,
            defaults={'full_name': self.request.user.username or self.request.user.email},
        )
        return profile


class SeedDemoDataView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        result = seed_demo_data_for_user(request.user)
        return Response(
            {'seeded': True, **result},
            status=status.HTTP_200_OK,
        )
