import { useEffect } from 'react';

export const APP_TITLE = 'CRM Systeem';

/** Zet de tabbladnaam op "CRM Systeem - <pagina>", of alleen "CRM Systeem". */
export function useDocumentTitle(page?: string | null) {
  useEffect(() => {
    const clean = page?.trim();
    document.title = clean ? `${APP_TITLE} - ${clean}` : APP_TITLE;
  }, [page]);
}
