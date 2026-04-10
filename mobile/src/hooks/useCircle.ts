import { useState, useCallback } from 'react'
import { api } from '../services/api'
import { Circle, Geofence } from '../types'

export function useCircle() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const createCircle = useCallback(async (name: string): Promise<Circle | null> => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await api.post<Circle>('/circles', { name })
      return data
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Erro ao criar círculo'
      setError(msg)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const joinCircle = useCallback(async (inviteCode: string): Promise<Circle | null> => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await api.post<Circle>('/circles/join', { inviteCode })
      return data
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Código inválido'
      setError(msg)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const getCircles = useCallback(async (): Promise<Circle[]> => {
    try {
      const { data } = await api.get<Circle[]>('/circles')
      return data
    } catch {
      return []
    }
  }, [])

  const getCircle = useCallback(async (id: string): Promise<Circle | null> => {
    try {
      const { data } = await api.get<Circle>(`/circles/${id}`)
      return data
    } catch {
      return null
    }
  }, [])

  const leaveCircle = useCallback(async (id: string): Promise<boolean> => {
    setLoading(true)
    setError(null)
    try {
      await api.delete(`/circles/${id}/leave`)
      return true
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Erro ao sair do círculo'
      setError(msg)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  const deleteCircle = useCallback(async (id: string): Promise<boolean> => {
    setLoading(true)
    setError(null)
    try {
      await api.delete(`/circles/${id}`)
      return true
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Erro ao excluir círculo'
      setError(msg)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  const createGeofence = useCallback(
    async (
      circleId: string,
      payload: { name: string; lat: number; lng: number; radiusM: number },
    ): Promise<Geofence | null> => {
      setLoading(true)
      setError(null)
      try {
        const { data } = await api.post<Geofence>(`/circles/${circleId}/geofences`, payload)
        return data
      } catch (e: unknown) {
        const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Erro ao criar zona'
        setError(msg)
        return null
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const deleteGeofence = useCallback(async (circleId: string, geofenceId: string): Promise<boolean> => {
    try {
      await api.delete(`/circles/${circleId}/geofences/${geofenceId}`)
      return true
    } catch {
      return false
    }
  }, [])

  const getMemberHistory = useCallback(
    async (circleId: string, memberId: string, days = 7) => {
      try {
        const { data } = await api.get(`/circles/${circleId}/members/${memberId}/history`, {
          params: { days },
        })
        return data
      } catch {
        return []
      }
    },
    [],
  )

  return {
    loading,
    error,
    createCircle,
    joinCircle,
    getCircles,
    getCircle,
    leaveCircle,
    deleteCircle,
    createGeofence,
    deleteGeofence,
    getMemberHistory,
  }
}
