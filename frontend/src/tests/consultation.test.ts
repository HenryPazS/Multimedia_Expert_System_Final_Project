import { describe, expect, it, vi } from 'vitest'
import { createHttpConsultation } from '../services/httpConsultation'
import { createMockConsultation } from '../services/mockConsultation'
import type { Feedback, MediaPreference, PatientProfile } from '../types/consultation'

const profile: PatientProfile = { age: 2, interests: ['animals', 'colors'], preferences: ['visuals', 'video', 'audio'] }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const apiSession = {
  sessionId: 'deadbeef',
  activity: {
    mediaType: 'images',
    manualIntervention: false,
    firedRules: ['Rule 1'],
    rationale: 'Images are recommended.',
    media: [{
      id: 15, title: 'Space image', mediaType: 'images', category: 'space',
      url: '/media/images/space/image.png',
    }],
  },
  facts: ['Age=2'],
  feedbackHistory: [],
}

describe('simulated consultation', () => {
  it('shows the recorded C++ sample sequence and advances after effective feedback', async () => {
    const service = createMockConsultation()
    const initial = await service.start(profile)
    const next = await service.submitFeedback(initial.id, 'ineffective')
    const fallback = await service.submitFeedback(initial.id, 'disruptive')
    const retained = await service.submitFeedback(initial.id, 'effective')
    expect(initial.history).toHaveLength(1)
    expect(next.history.at(-1)?.firedRules).toEqual(['Rule 8'])
    expect(fallback.history.map((entry) => entry.recommendedMediaType)).toEqual(['images', 'video', 'music'])
    expect(fallback.history.at(-1)?.firedRules).toEqual(['Rule 3', 'Rule 4'])
    expect(retained.history.at(-1)?.recommendedMediaType).toBe('manual_intervention')
  })

  it('does not repeat media as each feedback value advances the consultation', async () => {
    const service = createMockConsultation()
    const initial = await service.start({
      ...profile, preferences: ['visuals', 'video', 'audio', 'interaction'],
    })
    const video = await service.submitFeedback(initial.id, 'ineffective')
    const music = await service.submitFeedback(initial.id, 'disruptive')
    const games = await service.submitFeedback(initial.id, 'ineffective')
    const exhausted = await service.submitFeedback(initial.id, 'effective')

    expect([initial, video, music, games].map((session) => session.history.at(-1)?.recommendedMediaType))
      .toEqual(['images', 'video', 'music', 'games'])
    expect(exhausted.history.at(-1)?.recommendedMediaType).toBe('manual_intervention')
  })

  it('handles missing media, exhausted preferences, and a closed session', async () => {
    const service = createMockConsultation()
    const initial = await service.start({ ...profile, preferences: ['interaction'] })
    expect(initial.history[0].recommendedMediaType).toBe('games')
    expect(initial.history[0].item).toBeUndefined()
    const next = await service.submitFeedback(initial.id, 'disruptive')
    expect(next.history.at(-1)?.recommendedMediaType).toBe('manual_intervention')
    await expect(service.submitFeedback(initial.id, 'effective')).rejects.toThrow('no activity')
    await expect(service.end(initial.id)).resolves.toMatchObject({ status: 'ended' })
    await expect(service.submitFeedback(initial.id, 'effective')).rejects.toThrow('no longer active')
  })

  it('rejects unsupported inputs without altering the current recommendation', async () => {
    const service = createMockConsultation()
    await expect(service.start({ ...profile, age: Infinity })).rejects.toThrow('Enter an age')
    await expect(service.start({ ...profile, age: 19 })).rejects.toThrow('between zero and 18')
    await expect(service.start({ ...profile, preferences: ['unknown' as MediaPreference] })).rejects.toThrow('supported media')
    const initial = await service.start(profile)
    await expect(service.submitFeedback(initial.id, 'unknown' as Feedback)).rejects.toThrow('Unsupported feedback')
    const next = await service.submitFeedback(initial.id, 'ineffective')
    expect(next.feedback).toHaveLength(1)
    expect(next.history.at(-1)?.recommendedMediaType).toBe('video')
  })
})

describe('backend HTTP adapter', () => {
  it('maps backend sessions, sends feedback, and deletes ended sessions', async () => {
    const updated = {
      ...apiSession,
      activity: {
        ...apiSession.activity,
        mediaType: 'video',
        firedRules: ['Rule 8'],
        rationale: 'Try the next media preference.',
        media: [{
          id: 16, title: 'Space video', mediaType: 'video', category: 'space',
          url: '/media/video/space/video.mp4',
        }],
      },
      feedbackHistory: ['ineffective'],
    }
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(apiSession, 201))
      .mockResolvedValueOnce(json(updated))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    const service = createHttpConsultation(undefined, fetcher)
    const started = await service.start(profile)
    expect(started).toMatchObject({
      id: apiSession.sessionId,
      status: 'active',
      history: [{
        recommendedMediaType: 'images',
        firedRules: ['Rule 1'],
        item: { kind: 'image', url: '/media/images/space/image.png' },
      }],
    })
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/sessions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile),
    })
    const next = await service.submitFeedback(started.id, 'ineffective')
    expect(next.history.at(-1)).toMatchObject({ recommendedMediaType: 'video', item: { kind: 'video' } })
    expect(next.feedback).toEqual([{ value: 'ineffective', previousCategory: 'images' }])
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/sessions/deadbeef/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"feedback":"ineffective"}',
    })
    await expect(service.end(started.id)).resolves.toMatchObject({ status: 'ended' })
    expect(fetcher).toHaveBeenNthCalledWith(3, '/api/sessions/deadbeef', { method: 'DELETE' })
  })

  it('reports a failed feedback request and accepts a subsequent successful request', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(apiSession, 201))
      .mockResolvedValueOnce(json({ error: 'Feedback temporarily unavailable.' }, 503))
      .mockResolvedValueOnce(json({
        ...apiSession,
        activity: { ...apiSession.activity, mediaType: 'video', media: [] },
        feedbackHistory: ['ineffective'],
      }))
    const service = createHttpConsultation(undefined, fetcher)
    const started = await service.start(profile)
    await expect(service.submitFeedback(started.id, 'ineffective')).rejects.toThrow('Feedback temporarily unavailable.')
    await expect(service.submitFeedback(started.id, 'ineffective')).resolves.toMatchObject({
      history: [{ recommendedMediaType: 'images' }, { recommendedMediaType: 'video' }],
    })
    expect(fetcher).toHaveBeenLastCalledWith('/api/sessions/deadbeef/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"feedback":"ineffective"}',
    })
  })

  it('does not add the same activity to history when Effective keeps it playing', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(apiSession, 201))
      .mockResolvedValueOnce(json({
        ...apiSession,
        activity: { ...apiSession.activity, firedRules: ['Rule 7'], rationale: 'Keep this activity.' },
        feedbackHistory: ['effective'],
      }))
    const service = createHttpConsultation(undefined, fetcher)
    const started = await service.start(profile)

    const retained = await service.submitFeedback(started.id, 'effective')

    expect(retained.history).toHaveLength(1)
    expect(retained.history[0]).toMatchObject({
      firedRules: ['Rule 7'],
      rationale: 'Keep this activity.',
    })
    expect(retained.feedback).toEqual([{ value: 'effective', previousCategory: 'images' }])
  })

  it.each([
    { ...apiSession, activity: { ...apiSession.activity, mediaType: 'unknown' } },
    { ...apiSession, activity: { ...apiSession.activity, manualIntervention: true } },
    { ...apiSession, activity: { ...apiSession.activity, media: [{ ...apiSession.activity.media[0], url: '//invalid.test/image.png' }] } },
    null,
  ])('rejects invalid success response %#', async (payload) => {
    const service = createHttpConsultation(undefined, vi.fn<typeof fetch>().mockResolvedValue(json(payload, 201)))
    await expect(service.start(profile)).rejects.toThrow('invalid session')
  })

  it('rejects successful responses with an unexpected status code', async () => {
    const service = createHttpConsultation(undefined, vi.fn<typeof fetch>().mockResolvedValue(json(apiSession)))
    await expect(service.start(profile)).rejects.toThrow('invalid response')
  })

  it('provides fallback messages for network and non-JSON server errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(json(apiSession, 201))
      .mockResolvedValueOnce(new Response('Internal error', { status: 500 }))
    const service = createHttpConsultation(undefined, fetcher)
    await expect(service.start(profile)).rejects.toThrow('Could not reach')
    const started = await service.start(profile)
    await expect(service.submitFeedback(started.id, 'ineffective')).rejects.toThrow('HTTP 500')
  })
})
