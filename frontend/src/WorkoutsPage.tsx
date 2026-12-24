import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  WORKOUTS_PAGE_SIZE,
  deleteWorkout,
  describeError,
  fetchProgram,
  fetchWorkout,
  fetchWorkouts,
} from './api'
import Glyph from './Glyph'
import type { Workout, WorkoutSummary } from './api'
import BackButton from './BackButton'
import { formatSet, formatShortDay, shorten } from './format'
import Movement from './Movement'
import { useI18n } from './i18n/context'
import { recordPositions, useExerciseHistory } from './history'
import { workingSets } from './warmup'
import Icon from './Icon'
import { monthName } from './progress'
import SessionSummary from './SessionSummary'
import type { SessionTiming } from './sessionSummary'
import { weekdayShort } from './week'
import WorkoutEditor from './WorkoutEditor'
import { clearDraft, latestDraft, loadDraft } from './workoutDraft'
import type { WorkoutDraft } from './workoutDraft'
import type { WeightUnit } from './units'

const NOTE_PREVIEW_LENGTH = 80

/** The names of the program days the workouts were started from, by day id. */
function useDayNames(token: string, workouts: { program_id?: number | null }[] | null): Map<number, string> {
  const [names, setNames] = useState<Map<number, string>>(new Map())
  const programs = [...new Set((workouts ?? []).flatMap((workout) => workout.program_id ?? []))].sort().join(',')

  useEffect(() => {
    if (programs === '') return
    let cancelled = false
    // One that fails to load only leaves its workouts without a name
    void Promise.allSettled(programs.split(',').map((id) => fetchProgram(token, Number(id)))).then((results) => {
      if (cancelled) return
      const days = results.flatMap((result) => (result.status === 'fulfilled' ? result.value.days : []))
      setNames(new Map(days.map((day) => [day.id, day.name])))
    })
    return () => {
      cancelled = true
    }
  }, [token, programs])

  return names
}

/** Newest first, in groups of one month. */
function byMonth(workouts: WorkoutSummary[]): { month: string; items: WorkoutSummary[] }[] {
  const groups: { month: string; items: WorkoutSummary[] }[] = []
  for (const workout of workouts) {
    const month = `${workout.performed_on.slice(0, 7)}-01`
    const last = groups[groups.length - 1]
    if (last?.month === month) last.items.push(workout)
    else groups.push({ month, items: [workout] })
  }
  return groups
}

type View =
  | { kind: 'list' }
  | { kind: 'detail'; id: number }
  // Right after a session is first saved, once; Done goes on to its detail
  | { kind: 'summary'; workout: Workout; timing: SessionTiming }
  | { kind: 'new'; draft: WorkoutDraft | null }
  | { kind: 'edit'; workout: Workout; draft: WorkoutDraft | null; train?: boolean }
  // To train now: on its way from the server
  | { kind: 'starting'; id: number }

/**
 * The workouts, newest first, a page at a time.
 *
 * Mounted afresh each time the list is shown, so after a change it reloads
 * from the first page instead of keeping pages whose offsets have shifted.
 */
function WorkoutList({
  token,
  onOpen,
  onNew,
}: {
  token: string
  onOpen: (id: number) => void
  onNew: () => void
}) {
  const { t } = useI18n()
  const [workouts, setWorkouts] = useState<WorkoutSummary[] | null>(null)
  // A full page means there may be more; an empty next page then just ends it
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchWorkouts(token)
      .then((page) => {
        if (cancelled) return
        setWorkouts(page)
        setHasMore(page.length === WORKOUTS_PAGE_SIZE)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const names = useDayNames(token, workouts)

  async function handleLoadMore(loaded: WorkoutSummary[]) {
    setError(null)
    setLoadingMore(true)
    try {
      const page = await fetchWorkouts(token, WORKOUTS_PAGE_SIZE, loaded.length)
      // A workout added elsewhere meanwhile shifts the pages: skip repeats
      const seen = new Set(loaded.map((workout) => workout.id))
      setWorkouts([...loaded, ...page.filter((workout) => !seen.has(workout.id))])
      setHasMore(page.length === WORKOUTS_PAGE_SIZE)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <section className="history">
      <div className="page-head">
        <h2>{t('nav.training')}</h2>
        <button type="button" aria-label={t('workouts.new')} onClick={onNew}>
          <Icon name="plus" />
          {t('common.new')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {workouts === null && !error && <p className="muted">{t('app.loading')}</p>}
      {workouts?.length === 0 && <p className="muted empty">{t('workouts.none')}</p>}
      {byMonth(workouts ?? []).map((group) => (
        <section key={group.month} className="month" aria-labelledby={`month-${group.month}`}>
          <h3 id={`month-${group.month}`}>
            <Glyph name="calendar" />
            {monthName(group.month)}
            <span className="muted">{group.month.slice(0, 4)}</span>
          </h3>
          <ul role="list">
            {group.items.map((workout) => {
              const name = names.get(workout.program_day_id ?? -1)
              return (
                <li key={workout.id}>
                  <button type="button" className="history-row" onClick={() => onOpen(workout.id)}>
                    <span className="history-day">
                      <span className="num">{Number(workout.performed_on.slice(8))}</span>
                      <span className="muted">{weekdayShort(workout.performed_on)}</span>
                    </span>
                    <span className="grow">
                      <strong>{name || t('count.exercises', { count: workout.exercise_count })}</strong>
                      {workout.note && <span className="muted">{shorten(workout.note, NOTE_PREVIEW_LENGTH)}</span>}
                    </span>
                    <span className="num">{t('count.sets', { count: workout.set_count })}</span>
                    <Icon name="right" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {workouts && hasMore && (
        <button
          type="button"
          className="secondary"
          disabled={loadingMore}
          onClick={() => void handleLoadMore(workouts)}
        >
          {loadingMore ? t('app.loading') : t('common.loadMore')}
        </button>
      )}
    </section>
  )
}

function WorkoutDetail({
  token,
  id,
  onBack,
  onDeleted,
  onEdit,
  weightUnit,
}: {
  token: string
  id: number
  onBack: () => void
  /** Gone from the server: its draft on this device goes too */
  onDeleted: () => void
  onEdit: (workout: Workout) => void
  weightUnit: WeightUnit
}) {
  const { t } = useI18n()
  const [workout, setWorkout] = useState<Workout | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchWorkout(token, id)
      .then((loaded) => {
        if (!cancelled) setWorkout(loaded)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, id])

  // The best set before this workout, per exercise, to spot records; an
  // exercise is not marked until its best arrives, and a failure marks none
  const histories = useExerciseHistory(
    token,
    workout ? workout.exercises.map((item) => item.exercise_id) : [],
    workout ? workout.id : null,
  )
  const bests = new Map([...histories].map(([exerciseId, history]) => [exerciseId, history.best]))
  const records = workout ? recordPositions(workout, bests) : new Set<string>()

  const names = useDayNames(token, workout ? [workout] : null)
  const name = names.get(workout?.program_day_id ?? -1)

  async function handleDelete(loaded: Workout) {
    if (!window.confirm(t('workouts.deleteConfirm', { day: formatShortDay(loaded.performed_on) }))) {
      return
    }
    setError(null)
    setDeleting(true)
    try {
      await deleteWorkout(token, loaded.id)
      onDeleted()
    } catch (err) {
      setError(describeError(err))
      setDeleting(false)
    }
  }

  return (
    <section className="workout-detail">
      <BackButton label={t('workouts.back')} onClick={onBack} />
      {error && <p className="error">{error}</p>}
      {!workout && !error && <p className="muted">{t('app.loading')}</p>}
      {workout && (
        <>
          <div className="page-head">
            <h2>{name || formatShortDay(workout.performed_on)}</h2>
            <p className="num">
              {name && (
                <>
                  {formatShortDay(workout.performed_on)}
                  <br />
                </>
              )}
              {t('count.sets', { count: workout.exercises.reduce((sum, item) => sum + workingSets(item.sets).length, 0) })}
            </p>
          </div>
          {workout.note && <p className="workout-note">{workout.note}</p>}
          {workout.exercises.length === 0 && <p className="muted">{t('workouts.noExercises')}</p>}
          {workout.exercises.map((item, index) => (
            // The same exercise may appear twice in a workout: the index is the key
            <div key={index} className="workout-exercise">
              <h3><Glyph name="workouts" />{item.exercise_name}</h3>
              <Movement exercise={item.exercise_name} />
              {/* The role: without list markers Safari would not call it a list */}
              <ol className="sets" role="list">
                {item.sets.map((set, setIndex) => (
                  <li key={setIndex} className={set.warmup ? 'warmup' : records.has(`${index}.${setIndex}`) ? 'best' : undefined}>
                    {formatSet(set.reps, set.weight_kg, weightUnit)}
                    {set.warmup && <span className="warmup-label">{t('warmup.label')}</span>}
                    {records.has(`${index}.${setIndex}`) && (
                      <span
                        className="record"
                        title={t('history.recordScope')}
                      >
                        {t('history.record')}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={deleting}
              onClick={() => onEdit(workout)}
            >
              {t('common.edit')}
            </button>
            <button
              type="button"
              className="link danger"
              disabled={deleting}
              onClick={() => void handleDelete(workout)}
            >
              {deleting ? t('common.deleting') : t('common.delete')}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/** A workout just started, fetched to be trained at once. */
function Starting({
  token,
  id,
  onLoaded,
  onBack,
}: {
  token: string
  id: number
  onLoaded: (workout: Workout) => void
  onBack: () => void
}) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const loaded = useEffectEvent(onLoaded)

  useEffect(() => {
    let cancelled = false
    fetchWorkout(token, id)
      .then((workout) => {
        if (!cancelled) loaded(workout)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, id])

  if (!error) return <p className="muted">{t('app.loading')}</p>
  return (
    <>
      <BackButton label={t('workouts.back')} onClick={onBack} />
      <p className="error">{error}</p>
    </>
  )
}

/** The workouts tab; `open` opens one workout first, e.g. one just started. */
export default function WorkoutsPage({
  token,
  weightUnit,
  open = null,
  owner,
}: {
  token: string
  weightUnit: WeightUnit
  open?: { id: number; train: boolean } | 'new' | null
  /** The signed-in account, whose unsaved workout this device keeps */
  owner: number
}) {
  const { t } = useI18n()
  // A workout left unsaved here opens again where it was, unless the app
  // asked for another one (just started from a program); then a line says so
  const [view, setView] = useState<View>(() => {
    const asked = open === 'new' ? null : open
    if (asked && !asked.train) return { kind: 'detail', id: asked.id }
    const draft = asked ? loadDraft(localStorage, owner, asked.id) : latestDraft(localStorage, owner)
    if (open === 'new' && !draft) return { kind: 'new', draft: null }
    if (asked && !draft) return { kind: 'starting', id: asked.id }
    if (!draft) return { kind: 'list' }
    return draft.initial ? { kind: 'edit', workout: draft.initial, draft } : { kind: 'new', draft }
  })
  // Another view starts at its top; not on arriving, when the tab has its own place
  const lastKind = useRef(view.kind)
  useLayoutEffect(() => {
    if (lastKind.current !== view.kind) window.scrollTo(0, 0)
    lastKind.current = view.kind
  }, [view.kind])
  const showList = () => setView({ kind: 'list' })
  const showDetail = (id: number) => setView({ kind: 'detail', id })
  // A save with a summary shows it first; any other goes to the workout
  const showSaved = (workout: Workout, timing: SessionTiming | null) =>
    setView(timing ? { kind: 'summary', workout, timing } : { kind: 'detail', id: workout.id })
  const openNew = () => setView({ kind: 'new', draft: loadDraft(localStorage, owner, null) })
  const openEdit = (workout: Workout) =>
    setView({ kind: 'edit', workout, draft: loadDraft(localStorage, owner, workout.id) })
  // Read again on every view: Save or Discard may just have cleared it
  const pending =
    view.kind === 'list' || view.kind === 'detail' || view.kind === 'summary'
      ? latestDraft(localStorage, owner)
      : null

  return (
    <div className="page">
      {pending && (
        <section className="card draft-banner" aria-label={t('workouts.draftTitle')}>
          <p>{t('workouts.draftPending', { day: formatShortDay(pending.fields.performedOn) })}</p>
          <button
            type="button"
            onClick={() =>
              setView(
                pending.initial
                  ? { kind: 'edit', workout: pending.initial, draft: pending }
                  : { kind: 'new', draft: pending },
              )
            }
          >
            {t('workouts.draftContinue')}
          </button>
        </section>
      )}
      {view.kind === 'list' && (
        <WorkoutList
          token={token}
          onOpen={showDetail}
          onNew={openNew}
        />
      )}
      {view.kind === 'starting' && (
        <Starting
          token={token}
          id={view.id}
          onLoaded={(workout) => setView({ kind: 'edit', workout, draft: null, train: true })}
          onBack={showList}
        />
      )}
      {view.kind === 'detail' && (
        <WorkoutDetail
          token={token}
          id={view.id}
          onBack={showList}
          onDeleted={() => {
            clearDraft(localStorage, owner, view.id)
            showList()
          }}
          onEdit={openEdit}
          weightUnit={weightUnit}
        />
      )}
      {view.kind === 'summary' && (
        <SessionSummary
          token={token}
          workout={view.workout}
          timing={view.timing}
          weightUnit={weightUnit}
          onDone={() => showDetail(view.workout.id)}
        />
      )}
      {view.kind === 'new' && (
        <WorkoutEditor
          token={token}
          initial={null}
          onSaved={showSaved}
          onCancel={showList}
          weightUnit={weightUnit}
          owner={owner}
          draft={view.draft}
        />
      )}
      {view.kind === 'edit' && (
        <WorkoutEditor
          token={token}
          initial={view.workout}
          running={view.train}
          onSaved={showSaved}
          onCancel={() => showDetail(view.workout.id)}
          onDropped={showList}
          weightUnit={weightUnit}
          owner={owner}
          draft={view.draft}
        />
      )}
    </div>
  )
}
