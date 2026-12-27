from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import User, UserProfile


class UserProfileSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)
    id = serializers.UUIDField(source='user.id', read_only=True)

    class Meta:
        model = UserProfile
        fields = (
            'id',
            'email',
            'full_name',
            'phone',
            'upi_id',
            'avatar_color',
            'country',
            'default_currency',
            'theme_preference',
            'notify_split_reminders',
            'notify_expense_alerts',
            'notify_weekly_digest',
            'default_payment_method',
            'auto_suggest_friends',
            'default_split_mode',
            'updated_at',
        )
        read_only_fields = ('id', 'email', 'updated_at')


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    full_name = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default='')
    country = serializers.CharField(max_length=80, required=False, default='India')
    default_currency = serializers.ChoiceField(
        choices=('INR', 'USD', 'EUR', 'GBP'),
        required=False,
        default='INR',
    )

    def validate_email(self, value):
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return normalized

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        full_name = validated_data['full_name'].strip()
        user = User.objects.create_user(
            email=validated_data['email'],
            password=validated_data['password'],
            username=validated_data['email'].split('@')[0],
        )
        UserProfile.objects.create(
            user=user,
            full_name=full_name,
            phone=validated_data.get('phone', ''),
            country=validated_data.get('country', 'India'),
            default_currency=validated_data.get('default_currency', 'INR'),
        )
        return user


class SplitSmartTokenObtainPairSerializer(TokenObtainPairSerializer):
    username_field = 'email'

    def validate(self, attrs):
        raw_email = attrs.get(self.username_field)
        if isinstance(raw_email, str):
            normalized = raw_email.strip().lower()
            matched_user = User.objects.filter(email__iexact=normalized).first()
            attrs[self.username_field] = matched_user.email if matched_user else normalized
        data = super().validate(attrs)
        profile, _ = UserProfile.objects.get_or_create(
            user=self.user,
            defaults={'full_name': self.user.username or self.user.email.split('@')[0]},
        )
        data['user'] = UserProfileSerializer(profile).data
        return data
