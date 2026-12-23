import type { ComponentPropsWithRef } from 'react'

const BASE =
  'inline-flex min-h-target items-center justify-center gap-3 rounded-sm type-ui transition-transform duration-120 ease-out-snappy active:scale-98 aria-disabled:cursor-default'

export const BUTTON = {
  primary: `${BASE} bg-fjord px-5 text-on-accent`,
  secondary: `${BASE} border border-control px-5 text-ink`,
  quiet: `${BASE} min-w-target text-ink-muted underline-offset-4 pointer-fine:hover:text-ink pointer-fine:hover:underline`,
}

type Props = ComponentPropsWithRef<'button'> & { variant?: keyof typeof BUTTON }

export function Button({ variant = 'quiet', className = '', type = 'button', ...rest }: Props) {
  return <button type={type} className={`${BUTTON[variant]} ${className}`} {...rest} />
}
