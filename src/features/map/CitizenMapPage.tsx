import { useSearchParams } from 'react-router-dom';
import { JabalpurMap } from './JabalpurMap';

export function CitizenMapPage() {
  const [params] = useSearchParams();
  const selectId = params.get('select');

  return <JabalpurMap mode="citizen" initialSelectedId={selectId} />;
}
