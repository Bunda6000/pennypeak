"""Darko on his phone: a browser that counts every tap. Needs `pip install playwright`.

    from darko import Darko
    with Darko() as d:
        d.login()
        d.tap(d.page.get_by_text('Set a savings goal'))
        d.snap('goal')          # /tmp/darko/goal.png: look at it
        print(d.taps, d.read())

`python tools/darko/darko.py` signs him up when needed and walks through the main screens.
Works only with the local copy that start.sh runs.
"""

import json
import os
import re
import subprocess
import urllib.request

from playwright.sync_api import sync_playwright

URL = 'http://localhost:5173'
EMAIL = 'darko@example.test'
# Opens nothing but the throwaway local database.
PASSWORD = 'darko-local-test-only'
SHOTS = '/tmp/darko'


class Darko:
    def __init__(self, locale='en-GB', scheme='dark'):
        self.locale, self.scheme = locale, scheme
        self.taps = 0
        self.errors = []

    def __enter__(self):
        os.makedirs(SHOTS, exist_ok=True)
        self._pw = sync_playwright().start()
        self._browser = self._pw.chromium.launch()
        context = self._browser.new_context(
            viewport={'width': 390, 'height': 800},
            locale=self.locale,
            color_scheme=self.scheme,
            has_touch=True,
        )
        self.page = context.new_page()
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        return self

    def __exit__(self, *_):
        print(f'taps: {self.taps}, page errors: {self.errors}')
        self._browser.close()
        self._pw.stop()

    def tap(self, target, wait=900):
        self.taps += 1
        target.click(timeout=5000)
        self.page.wait_for_timeout(wait)

    def type(self, target, text):
        self.taps += 1
        target.fill(text)
        self.page.wait_for_timeout(150)

    def open(self, path='/'):
        self.page.goto(URL + path)
        self.page.wait_for_timeout(2500)

    def snap(self, name):
        self.page.screenshot(path=f'{SHOTS}/{name}.png', full_page=True)

    def read(self):
        return self.page.locator('main').inner_text()

    def sign_up(self, country='maced'):
        """An English phone makes the app guess the wrong country, so he corrects it."""
        page = self.page
        self.open('/register')
        self.type(page.get_by_label('Email'), EMAIL)
        self.type(page.get_by_label('Password', exact=True), PASSWORD)
        self.type(page.get_by_label('Name (optional)'), 'Darko')
        self.tap(page.get_by_label('Country you live in'))
        self.type(page.get_by_role('searchbox'), country)
        page.keyboard.press('Enter')
        self.tap(page.get_by_role('button', name='Create account'), 3000)

    def login(self):
        page = self.page
        self.open('/login')
        # By type, not by text, so that it also works in Macedonian.
        page.locator('input[type=email]').fill(EMAIL)
        page.locator('input[type=password]').fill(PASSWORD)
        page.locator('form button[type=submit]').click()
        page.wait_for_timeout(2500)
        if '/login' in page.url:
            self.sign_up()
        self.open('/')
        self.taps = 0

    def bill_arrives(self, subject, text, sender='e-smetka@telekom-test.mk'):
        """An email reaches his bills address."""
        self.open('/inbox')
        steps = self.page.get_by_text('Address and steps')
        if steps.count():
            steps.click()
        token = re.search(r'bills-\w+', self.page.locator('main').inner_text())[0]
        body = {'to': f'{token}@bills.local.test', 'from': sender, 'subject': subject, 'text': text}
        urllib.request.urlopen(
            urllib.request.Request(
                'http://localhost:3000/api/v1/inbound/email',
                data=json.dumps(body).encode(),
                headers={
                    'content-type': 'application/json',
                    'x-inbound-secret': 'darko-local-secret-1234',
                },
            )
        )

    def week_passes(self, days=7):
        """Moves his balance checks back, so that the next one is due (ADR-074)."""
        moved = ', '.join(
            [f'{c} = {c} - {days}' for c in ('day', 'from_day')]
            + [f"{c} = {c} - interval '{days} days'" for c in ('taken_at', 'from_at')]
        )
        user = f"(select id from users where email = '{EMAIL}')"
        query = f"update transactions set occurred_on = occurred_on - {days} where kind = 'weekly' and user_id = {user}; update weekly_checks set {moved} where user_id = (select id from users where email = '{EMAIL}')"
        psql = ['/usr/lib/postgresql/16/bin/psql', '-h', 'localhost', '-p', '5479', '-U', 'postgres']
        subprocess.run([*psql, '-d', 'darko', '-qc', query], check=True)


if __name__ == '__main__':
    with Darko() as d:
        d.login()
        for path in ['/', '/spending', '/inbox', '/goals', '/coach', '/income', '/settings']:
            d.open(path)
            d.snap(path.strip('/') or 'home')
            print(f'--- {path}\n{d.read()[:600]}\n')
