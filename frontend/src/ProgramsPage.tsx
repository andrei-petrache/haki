import { useEffect, useRef, useState } from 'react'
import {
  PROGRAMS_PAGE_SIZE,
  deleteProgram,
  describeError,
  fetchProgram,
  fetchPrograms,
  startWorkout,
} from './api'
import type { Program, ProgramSummary } from './api'
import BackButton from './BackButton'
import DayChoice from './DayChoice'
import { formatPlanned, localDateString } from './format'
import Icon from './Icon'
import Movement from './Movement'
import { useI18n } from './i18n/context'
import ProgramEditor from './ProgramEditor'
import { markStarted } from './justStarted'
import { STARTERS, addStarter } from './starterPrograms'
import type { Starter } from './starterPrograms'
import { dateError } from './workoutForm'
import type { WeightUnit } from './units'

type View =
  | { kind: 'list' }
  | { kind: 'detail'; id: number }
  | { kind: 'new' }
  | { kind: 'edit'; program: Program }

/**
 * The programs, by name, a page at a time.
 *
 * Mounted afresh each time the list is shown, so after a change it reloads
 * from the first page instead of keeping pages whose offsets have shifted
 * (a new name can land anywhere in the order).
 */
function ProgramList({
  token,
  onOpen,
  onNew,
}: {
  token: string
  onOpen: (id: number) => void
  onNew: () => void
}) {
  const { t, locale } = useI18n()
  const [adding, setAdding] = useState(false)
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  // A full page means there may be more; an empty next page then just ends it
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPrograms(token)
      .then((page) => {
        if (cancelled) return
        setPrograms(page)
        setHasMore(page.length === PROGRAMS_PAGE_SIZE)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token])

  async function handleLoadMore(loaded: ProgramSummary[]) {
    setError(null)
    setLoadingMore(true)
    try {
      const page = await fetchPrograms(token, PROGRAMS_PAGE_SIZE, loaded.length)
      // A program added elsewhere meanwhile shifts the pages: skip repeats
      const seen = new Set(loaded.map((program) => program.id))
      setPrograms([...loaded, ...page.filter((program) => !seen.has(program.id))])
      setHasMore(page.length === PROGRAMS_PAGE_SIZE)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setLoadingMore(false)
    }
  }

  async function add(starter: Starter) {
    setError(null)
    setAdding(true)
    try {
      onOpen((await addStarter(token, starter, locale, t)).id)
    } catch (err) {
      setError(describeError(err))
      setAdding(false)
    }
  }

  return (
    <section className="history">
      <div className="page-head">
        <h2>{t('nav.programs')}</h2>
        <button type="button" aria-label={t('programs.new')} onClick={onNew}>
          <Icon name="plus" />
          {t('common.new')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {programs === null && !error && <p className="muted">{t('app.loading')}</p>}
      {programs?.length === 0 && (
        <>
          <p className="muted">{t('starter.intro')}</p>
          <ul className="program-list" role="list">
            {STARTERS.map((starter) => (
              <li key={starter.name}>
                <button type="button" className="program-row starter" disabled={adding} onClick={() => void add(starter)}>
                  <strong>{t(starter.name)}</strong>
                  <span className="muted">{t('count.days', { count: starter.days.length })}</span>
                  <Icon name="right" />
                  <span className="muted about">{t(starter.about)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {programs && programs.length > 0 && (
        <ul className="program-list" role="list">
          {programs.map((program) => (
            <li key={program.id}>
              <button type="button" className="program-row" onClick={() => onOpen(program.id)}>
                <strong>{program.name}</strong>
                <span className="muted">{t('count.days', { count: program.day_count })}</span>
                <Icon name="right" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {programs && hasMore && (
        <button
          type="button"
          className="secondary"
          disabled={loadingMore}
          onClick={() => void handleLoadMore(programs)}
        >
          {loadingMore ? t('app.loading') : t('common.loadMore')}
        </button>
      )}
    </section>
  )
}

function ProgramDetail({
  token,
  id,
  onBack,
  onEdit,
  onWorkoutStarted,
  weightUnit,
}: {
  token: string
  id: number
  onBack: () => void
  onEdit: (program: Program) => void
  onWorkoutStarted: (workoutId: number) => void
  weightUnit: WeightUnit
}) {
  const { t } = useI18n()
  const [program, setProgram] = useState<Program | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  // The day a workout started from this program is for, the user's local day
  const [performedOn, setPerformedOn] = useState(localDateString)
  const [dateProblem, setDateProblem] = useState<string | null>(null)
  // The day being started, for its button's label
  const [startingDay, setStartingDay] = useState<number | null>(null)
  // Set synchronously, unlike startingDay: a double click must not start twice
  const starting = useRef(false)

  useEffect(() => {
    let cancelled = false
    fetchProgram(token, id)
      .then((loaded) => {
        if (!cancelled) setProgram(loaded)
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err))
      })
    return () => {
      cancelled = true
    }
  }, [token, id])

  async function handleDelete(loaded: Program) {
    // Workouts already started from it stay: they are copies
    if (!window.confirm(t('programs.deleteConfirm', { name: loaded.name }))) return
    setError(null)
    setDeleting(true)
    try {
      await deleteProgram(token, loaded.id)
      onBack()
    } catch (err) {
      setError(describeError(err))
      setDeleting(false)
    }
  }

  async function handleStart(loaded: Program, dayId: number) {
    if (starting.current) return
    const problem = dateError(performedOn)
    setDateProblem(problem)
    setError(null)
    if (problem) return

    starting.current = true
    setStartingDay(dayId)
    try {
      const workout = await startWorkout(token, loaded.id, dayId, performedOn)
      markStarted(workout.id)
      onWorkoutStarted(workout.id)
    } catch (err) {
      setError(describeError(err))
    } finally {
      starting.current = false
      setStartingDay(null)
    }
  }

  const busy = deleting || startingDay !== null

  return (
    <section className="program-detail">
      <BackButton label={t('programs.back')} onClick={onBack} />
      {error && <p className="error">{error}</p>}
      {!program && !error && <p className="muted">{t('app.loading')}</p>}
      {program && (
        <>
          <h2>{program.name}</h2>
          <p className="start-day">
            <span className="muted">{t('programs.workoutDate')}</span>
            <DayChoice day={performedOn} onChange={setPerformedOn} fieldLabel={t('programs.workoutDate')} />
          </p>
          {dateProblem && <p className="error">{dateProblem}</p>}
          <p className="muted">
            {t('programs.copyNote')}
          </p>
          <div className="plan-days">
          {/* By position: the API returns the days in that order */}
          {program.days.map((day) => (
            <div key={day.id} className="plan-day">
              <div className="card-head">
                <h3>
                  <span className="muted">{t('programs.dayN', { n: day.position })}</span>
                  {day.name}
                </h3>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t('programs.startDay', { position: day.position, name: day.name })}
                  onClick={() => void handleStart(program, day.id)}
                >
                  {startingDay === day.id ? t('programs.starting') : t('next.start')}
                </button>
              </div>
              <ul className="plan-list">
                {day.exercises.map((item, index) => (
                  // The same exercise may appear twice in a day: the index is the key
                  <li key={index}>
                    <span className="grow">{item.exercise_name}</span>
                    <span className="plan-dose">{formatPlanned(item.sets, item.reps, item.weight_kg, weightUnit)}</span>
                    <Movement exercise={item.exercise_name} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          </div>
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => onEdit(program)}
            >
              {t('common.edit')}
            </button>
            <button
              type="button"
              className="link danger"
              disabled={busy}
              onClick={() => void handleDelete(program)}
            >
              {deleting ? t('common.deleting') : t('common.delete')}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

export default function ProgramsPage({
  token,
  weightUnit,
  onWorkoutStarted,
}: {
  token: string
  weightUnit: WeightUnit
  onWorkoutStarted: (workoutId: number) => void
}) {
  const [view, setView] = useState<View>({ kind: 'list' })
  const showList = () => setView({ kind: 'list' })
  const showDetail = (id: number) => setView({ kind: 'detail', id })

  return (
    <div className="page">
      {view.kind === 'list' && (
        <ProgramList
          token={token}
          onOpen={showDetail}
          onNew={() => setView({ kind: 'new' })}
        />
      )}
      {view.kind === 'detail' && (
        <ProgramDetail
          token={token}
          id={view.id}
          onBack={showList}
          onEdit={(program) => setView({ kind: 'edit', program })}
          onWorkoutStarted={onWorkoutStarted}
          weightUnit={weightUnit}
        />
      )}
      {view.kind === 'new' && (
        <ProgramEditor
          token={token}
          onSaved={showDetail}
          onCancel={showList}
          weightUnit={weightUnit}
        />
      )}
      {view.kind === 'edit' && (
        <ProgramEditor
          // A fresh editor per program: its fields start from that program
          key={view.program.id}
          token={token}
          initial={view.program}
          onSaved={showDetail}
          onCancel={() => showDetail(view.program.id)}
          weightUnit={weightUnit}
        />
      )}
    </div>
  )
}
