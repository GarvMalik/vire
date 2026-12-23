/** The one page that anybody can see. Plain HTML, so that nothing of the app is loaded before the password is given. */
import { THEME_SCRIPT } from '~/components/theme'
import { SIGN_IN_SAID } from '~/lib/shared/access'
import appCss from '~/styles/app.css?url'

/** `next` has been checked to be a plain path, so nothing here needs escaping. */
export function signInPage({ nonce, next, said }: { nonce: string; next: string; said?: 'wrong' | 'wait' | undefined }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in · Vire</title>
<link rel="stylesheet" href="${appCss}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script nonce="${nonce}">${THEME_SCRIPT}</script>
</head>
<body>
<main class="mx-auto w-full max-w-drawer px-5 py-16">
<h1 class="type-title">Vire</h1>
<p class="mt-2 type-body text-ink-muted">Sign in to open your words and reviews.</p>
<form method="post" action="/sign-in" class="mt-8 flex flex-col gap-4">
<input type="hidden" name="next" value="${next}">
<input type="text" name="username" value="Vire" autocomplete="username" hidden>
<div>
<label for="password" class="mb-1 block type-ui">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus maxlength="200"${said ? ' aria-describedby="said" aria-invalid="true"' : ''} class="min-h-target w-full rounded-sm border border-control bg-elevated px-3 py-2 type-body">
${said ? `<p id="said" role="alert" class="mt-2 type-body text-terracotta">${SIGN_IN_SAID[said]}</p>` : ''}
</div>
<div><button type="submit" class="inline-flex min-h-target items-center justify-center rounded-sm bg-fjord px-5 type-ui text-on-accent">Sign in</button></div>
</form>
</main>
</body>
</html>`
}
