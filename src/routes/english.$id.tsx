/** An old address of an item. */
import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/english/$id')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/decks/$id', params, replace: true })
  },
})
