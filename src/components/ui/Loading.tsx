import { useEffect, useState } from 'react'

/** Nothing for 150ms, then still hairlines in the shape of the content. */
export function Skeleton() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 150)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" aria-busy="true" className="pt-12">
      <span className="sr-only">Reading your cards</span>
      {show && (
        <div aria-hidden="true" className="flex flex-col gap-8">
          <div className="w-1/3 border-t border-border-strong" />
          <div className="w-2/3 border-t-2 border-border-strong" />
          <div className="border-t border-border" />
          <div className="w-1/2 border-t border-border" />
        </div>
      )}
    </div>
  )
}
