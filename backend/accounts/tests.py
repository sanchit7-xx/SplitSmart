from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase


class AccountsAuthTests(APITestCase):
    def test_register_login_profile_and_logout(self):
        # Register
        reg_resp = self.client.post(
            reverse('auth-register'),
            {
                'email': 'anita@splitsmart.in',
                'password': 'StrongPassword#2026',
                'full_name': 'Anita Deshmukh',
                'country': 'India',
                'default_currency': 'INR',
            },
            format='json',
        )
        self.assertEqual(reg_resp.status_code, status.HTTP_201_CREATED)
        self.assertIn('access', reg_resp.data)
        self.assertIn('refresh', reg_resp.data)
        self.assertEqual(reg_resp.data['user']['country'], 'India')

        # Duplicate email rejected
        dup_resp = self.client.post(
            reverse('auth-register'),
            {
                'email': 'anita@splitsmart.in',
                'password': 'StrongPassword#2026',
                'full_name': 'Anita Duplicate',
            },
            format='json',
        )
        self.assertEqual(dup_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Login
        login_resp = self.client.post(
            reverse('auth-login'),
            {'email': 'anita@splitsmart.in', 'password': 'StrongPassword#2026'},
            format='json',
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        access = login_resp.data['access']
        refresh = login_resp.data['refresh']

        # Unauthenticated profile rejected
        unauth = self.client.get(reverse('accounts-profile'))
        self.assertEqual(unauth.status_code, status.HTTP_401_UNAUTHORIZED)

        # Update country, currency & theme preferences
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
        patch_resp = self.client.patch(
            reverse('accounts-profile'),
            {
                'country': 'Singapore',
                'default_currency': 'USD',
                'theme_preference': 'dark',
                'notify_weekly_digest': True,
            },
            format='json',
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data['country'], 'Singapore')
        self.assertEqual(patch_resp.data['default_currency'], 'USD')
        self.assertEqual(patch_resp.data['theme_preference'], 'dark')
        self.assertTrue(patch_resp.data['notify_weekly_digest'])

        # Logout blacklists refresh token
        logout_resp = self.client.post(
            reverse('auth-logout'),
            {'refresh': refresh},
            format='json',
        )
        self.assertEqual(logout_resp.status_code, status.HTTP_200_OK)
