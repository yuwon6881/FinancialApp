import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyOpsToList, type QueuedOp } from '../lib/outbox'
import type { SearchableDocument } from '../lib/search/searchSources'

/** Other devices can change the vault without this one hearing of it. */
const KEEP_FOR_MS = 5 * 60_000

interface LoadedDocuments {
  documents: SearchableDocument[]
  revision: number
  loadedAt: number
}

/**
 * The vault's list, for search. Nothing else in the app holds all of it, and the server can only
 * list documents, not look for one, so the list is fetched the first time search opens and kept for
 * as long as it is still true. Its module stays off the start-up path, as the rest of the app keeps it.
 */
export function useSearchDocuments(isOpen: boolean, operations: QueuedOp[]) {
  const [loaded, setLoaded] = useState<LoadedDocuments | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')
  const loadedRef = useRef(loaded)
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestRef.current
    try {
      const [api, { documentDataRevision }] = await Promise.all([
        import('../lib/api/documents'), import('../lib/api/documentsCache'),
      ])
      const revision = documentDataRevision()
      const held = loadedRef.current
      if (held && held.revision === revision && Date.now() - held.loadedAt < KEEP_FOR_MS) return
      if (request !== requestRef.current) return
      setStatus('loading')
      const documents = await api.listAllDocuments()
      const years = [...new Set(documents.map(document => document.taxYear))]
      // A document is still worth finding by its name while its relief's name is out of reach.
      const reliefs = years.length === 0 ? {} : await api.getTaxReliefCategoryBatch(years).catch(() => ({}))
      if (request !== requestRef.current) return
      const names = new Map(Object.entries(reliefs).flatMap(([year, categories]) =>
        categories.map(category => [`${year}:${category.id}`, category.name] as const)))
      loadedRef.current = {
        documents: documents.map(document => ({
          ...document, reliefName: names.get(`${document.taxYear}:${document.reliefCategory}`),
        })),
        revision,
        loadedAt: Date.now(),
      }
      setLoaded(loadedRef.current)
      setStatus('idle')
    } catch {
      if (request === requestRef.current) setStatus('failed')
    }
  }, [])

  useEffect(() => {
    if (isOpen) void load()
  }, [isOpen, load])
  useEffect(() => () => { requestRef.current += 1 }, [])

  const held = loaded?.documents
  const documents = useMemo(() => held && applyOpsToList(held, operations, 'vaultDocument'), [held, operations])
  return {
    documents,
    // A list from before is shown while a newer one is on its way, or cannot be had.
    isLoading: status === 'loading' && !loaded,
    hasFailed: status === 'failed' && !loaded,
    load,
  }
}
