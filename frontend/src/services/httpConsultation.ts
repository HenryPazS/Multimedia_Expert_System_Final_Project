import type {
  ConsultationSession,
  Feedback,
  MediaCategory,
  MultimediaItem,
  Recommendation,
} from '../types/consultation'
import { validateProfile } from './consultation'
import type { ConsultationService } from './consultation'

const categories: Recommendation['recommendedMediaType'][] = [
  'images', 'video', 'music', 'games', 'manual_intervention',
]
const feedbackValues: Feedback[] = ['effective', 'ineffective', 'disruptive']
const mediaTypes: MediaCategory[] = ['images', 'video', 'music', 'games']
const apiOrigin = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ?? ''

interface ApiMedia {
  title: string
  mediaType: MediaCategory
  category: string
  url: string
}

interface ApiSession {
  sessionId: string
  activity: {
    mediaType: Recommendation['recommendedMediaType']
    manualIntervention: boolean
    firedRules: string[]
    rationale: string
    media: ApiMedia[]
  }
  feedbackHistory: Feedback[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function oneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === 'string' && values.some((candidate) => candidate === value)
}

function validMedia(value: unknown): value is ApiMedia {
  return record(value) &&
    typeof value.title === 'string' &&
    oneOf(value.mediaType, mediaTypes) &&
    typeof value.category === 'string' &&
    typeof value.url === 'string' &&
    /^(https?:\/\/[^/]|\/(?!\/))/.test(value.url)
}

function validApiSession(value: unknown): value is ApiSession {
  if (!record(value) || typeof value.sessionId !== 'string' || !value.sessionId ||
      !record(value.activity) || !oneOf(value.activity.mediaType, categories) ||
      typeof value.activity.manualIntervention !== 'boolean' ||
      typeof value.activity.rationale !== 'string' ||
      !Array.isArray(value.activity.firedRules) ||
      !value.activity.firedRules.every((rule) => typeof rule === 'string') ||
      !Array.isArray(value.activity.media) ||
      !value.activity.media.every(validMedia) ||
      !Array.isArray(value.feedbackHistory) ||
      !value.feedbackHistory.every((entry) => oneOf(entry, feedbackValues))) {
    return false
  }

  return value.activity.manualIntervention === (value.activity.mediaType === 'manual_intervention')
}

function recommendationFromApi(activity: ApiSession['activity'], mediaOrigin: string): Recommendation {
  const media = activity.media[0]
  let item: MultimediaItem | undefined
  if (media) {
    const kind = media.mediaType === 'images' ? 'image'
      : media.mediaType === 'video' ? 'video'
        : media.mediaType === 'music' ? 'audio' : 'game'
    item = {
      title: media.title,
      kind,
      url: media.url.startsWith('/') && mediaOrigin ? mediaOrigin + media.url : media.url,
      description: media.title,
    }
  }

  return {
    recommendedMediaType: activity.mediaType,
    rationale: activity.rationale,
    firedRules: activity.firedRules,
    ...(item ? { item } : {}),
  }
}

function sameActivity(left: Recommendation, right: Recommendation) {
  return left.recommendedMediaType === right.recommendedMediaType &&
    left.item?.title === right.item?.title &&
    left.item?.kind === right.item?.kind &&
    left.item?.url === right.item?.url
}

export function createHttpConsultation(baseUrl = `${apiOrigin}/api/sessions`, fetcher = fetch): ConsultationService {
  const sessions = new Map<string, ConsultationSession>()
  const mediaOrigin = /^https?:\/\//.test(baseUrl) ? new URL(baseUrl).origin : ''

  async function request(path: string, method: 'POST' | 'DELETE', body?: unknown) {
    let response: Response
    try {
      response = await fetcher(baseUrl + path, {
        method,
        ...(body === undefined ? {} : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      })
    } catch {
      throw new Error('Could not reach the consultation server. Please try again.')
    }

    if (response.status === 204) return { status: response.status, payload: undefined }

    const payload: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      const message = record(payload) && typeof payload.error === 'string' && payload.error
      throw new Error(message || `Consultation request failed (HTTP ${response.status}).`)
    }
    return { status: response.status, payload }
  }

  function decodeSession(payload: unknown, expectedId?: string): ApiSession {
    if (!validApiSession(payload) || (expectedId !== undefined && payload.sessionId !== expectedId)) {
      throw new Error('The consultation server returned an invalid session.')
    }
    return payload
  }

  return {
    async start(profile) {
      const error = Object.values(validateProfile(profile)).find(Boolean)
      if (error) throw new Error(error)

      const response = await request('', 'POST', profile)
      if (response.status !== 201) throw new Error('The consultation server returned an invalid response.')
      const payload = decodeSession(response.payload)
      if (payload.feedbackHistory.length !== 0) {
        throw new Error('The consultation server returned an invalid session.')
      }

      const session: ConsultationSession = {
        id: payload.sessionId,
        status: 'active',
        history: [recommendationFromApi(payload.activity, mediaOrigin)],
        feedback: [],
      }
      sessions.set(session.id, session)
      return session
    },
    async submitFeedback(id, value) {
      if (!oneOf(value, feedbackValues)) throw new Error('Unsupported feedback.')
      const previous = sessions.get(id)
      if (!previous || previous.status !== 'active') {
        throw new Error('This consultation is no longer active.')
      }

      const response = await request(`/${encodeURIComponent(id)}/feedback`, 'POST', { feedback: value })
      if (response.status !== 200) throw new Error('The consultation server returned an invalid response.')
      const payload = decodeSession(response.payload, id)
      if (payload.feedbackHistory.length !== previous.feedback.length + 1 ||
          payload.feedbackHistory.at(-1) !== value) {
        throw new Error('The consultation server returned an invalid session.')
      }

      const previousRecommendation = previous.history.at(-1)
      if (!previousRecommendation) throw new Error('This consultation has no activity to evaluate.')
      const recommendation = recommendationFromApi(payload.activity, mediaOrigin)
      const session: ConsultationSession = {
        ...previous,
        history: sameActivity(previousRecommendation, recommendation)
          ? [...previous.history.slice(0, -1), recommendation]
          : [...previous.history, recommendation],
        feedback: [...previous.feedback, {
          value,
          previousCategory: previousRecommendation.recommendedMediaType,
        }],
      }
      sessions.set(id, session)
      return session
    },
    async end(id) {
      const previous = sessions.get(id)
      if (!previous || previous.status !== 'active') {
        throw new Error('This consultation is no longer active.')
      }

      const response = await request(`/${encodeURIComponent(id)}`, 'DELETE')
      if (response.status !== 204) throw new Error('The consultation server returned an invalid response.')
      const session: ConsultationSession = { ...previous, status: 'ended' }
      sessions.set(id, session)
      return session
    },
  }
}
