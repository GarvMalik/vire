import { useLoad } from '../useLoad'
import { studyApi } from '../study-client'
import { LeechLine } from '../leeches/LeechLine'

/** At the end of a session: one line when some cards keep slipping (REQ-008). */
export function Leeches() {
  const { state } = useLoad('leech-count', () => studyApi.getToday())
  return state.status === 'ready' ? <LeechLine count={state.data.leeches} /> : null
}
