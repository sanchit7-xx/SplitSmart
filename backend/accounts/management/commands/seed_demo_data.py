import os
from django.core.management.base import BaseCommand
from accounts.models import User
from accounts.seed import seed_demo_data_for_user


class Command(BaseCommand):
    help = 'Seed realistic Indian Rupee SplitSmart demo data for local development.'

    def handle(self, *args, **options):
        demo_email = os.environ.get('DEMO_USER_EMAIL', 'rohan.mehta@splitsmart.in')
        demo_password = os.environ.get('DEMO_USER_PASSWORD', 'SplitSmart@2026')

        user = User.objects.filter(email=demo_email).first()
        if not user:
            user = User.objects.create_user(
                email=demo_email,
                password=demo_password,
                username='rohan',
            )
            self.stdout.write(self.style.SUCCESS(f'Created demo user: {demo_email}'))

        result = seed_demo_data_for_user(user)
        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded demo data for {result['profile']} "
                f"({result['created_transactions']} new transactions)."
            )
        )
