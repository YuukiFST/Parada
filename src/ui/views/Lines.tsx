/**
 * Linhas tab (track 1D owns it from here; docs/design/r4/CONTRATOS.md). Contracts stub: title,
 * field, and the interim unified results of the retired Buscar tab.
 */
import '../styles/lines.css';
import { Empty, ViewHeader } from '../common';
import { SearchField, SearchResults } from './shared/Search';

export function LinesView() {
  return (
    <>
      <ViewHeader title="Linhas" back={false} />
      <SearchField
        field="lines"
        label="Buscar linha ou carro"
        placeholder="Ex.: 604, CPA ou Coxipó…"
      />
      <SearchResults
        field="lines"
        empty={<Empty>Digite o número ou o nome da linha, ou o número do carro</Empty>}
      />
    </>
  );
}
