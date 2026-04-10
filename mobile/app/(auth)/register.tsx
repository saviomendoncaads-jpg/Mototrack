import { zodResolver } from '@hookform/resolvers/zod'
import { Link, router } from 'expo-router'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { z } from 'zod'
import { FormField } from '../../src/components/FormField'
import { useAuth } from '../../src/hooks/useAuth'

const registerSchema = z
  .object({
    name: z.string().min(2, 'Nome deve ter ao menos 2 caracteres'),
    email: z.string().email('E-mail inválido'),
    phone: z
      .string()
      .regex(/^\+?[\d\s\-()]{10,15}$/, 'Telefone inválido')
      .optional()
      .or(z.literal('')),
    password: z.string().min(6, 'Senha deve ter ao menos 6 caracteres'),
    confirmPassword: z.string().min(1, 'Confirme a senha'),
    vehicleType: z.enum(['MOTORCYCLE', 'CAR']),
    plate: z
      .string()
      .regex(/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/, 'Placa inválida (ex: ABC1D23)')
      .optional()
      .or(z.literal('')),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'As senhas não coincidem',
    path: ['confirmPassword'],
  })

type RegisterForm = z.infer<typeof registerSchema>

const VEHICLE_OPTIONS: { label: string; icon: string; value: 'MOTORCYCLE' | 'CAR' }[] = [
  { label: 'Moto', icon: '🏍', value: 'MOTORCYCLE' },
  { label: 'Carro', icon: '🚗', value: 'CAR' },
]

export default function RegisterScreen() {
  const { register } = useAuth()
  const [loading, setLoading] = useState(false)

  const {
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', phone: '', password: '', confirmPassword: '', vehicleType: 'MOTORCYCLE', plate: '' },
  })

  async function onSubmit(data: RegisterForm) {
    setLoading(true)
    try {
      await register({
        name: data.name,
        email: data.email,
        phone: data.phone || undefined,
        password: data.password,
        vehicleType: data.vehicleType,
        plate: data.plate || undefined,
      })
      router.replace('/(app)')
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        'Erro ao criar conta. Tente novamente.'
      Alert.alert('Erro', message)
    } finally {
      setLoading(false)
    }
  }

  const selectedVehicle = watch('vehicleType')

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#f3f4f6' }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor="#1a3a5c" />

      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {/* Blue header */}
        <View className="px-6 pt-14 pb-8" style={{ backgroundColor: '#1a3a5c' }}>
          <Text className="text-white text-2xl font-bold">Criar conta</Text>
          <Text className="text-white/60 text-sm mt-1">Preencha os dados para começar</Text>
        </View>

        {/* Form */}
        <View className="flex-1 bg-gray-100 px-5 pt-6 pb-10">
          <Controller
            control={control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="Nome completo" placeholder="João Silva" autoCapitalize="words" autoComplete="name" onChangeText={onChange} onBlur={onBlur} value={value} error={errors.name?.message} />
            )}
          />
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="E-mail" placeholder="seu@email.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" onChangeText={onChange} onBlur={onBlur} value={value} error={errors.email?.message} />
            )}
          />
          <Controller
            control={control}
            name="phone"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="Telefone (opcional)" placeholder="(11) 99999-9999" keyboardType="phone-pad" autoComplete="tel" onChangeText={onChange} onBlur={onBlur} value={value} error={errors.phone?.message} />
            )}
          />
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="Senha" placeholder="Mínimo 6 caracteres" secureTextEntry autoComplete="new-password" onChangeText={onChange} onBlur={onBlur} value={value} error={errors.password?.message} />
            )}
          />
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField label="Confirmar senha" placeholder="••••••••" secureTextEntry onChangeText={onChange} onBlur={onBlur} value={value} error={errors.confirmPassword?.message} />
            )}
          />

          {/* Vehicle type */}
          <Text className="text-gray-500 text-sm font-medium mb-2">Tipo de veículo</Text>
          <Controller
            control={control}
            name="vehicleType"
            render={({ field: { onChange, value } }) => (
              <View className="flex-row gap-3 mb-4">
                {VEHICLE_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => onChange(opt.value)}
                    className="flex-1 py-4 rounded-2xl items-center border"
                    style={{
                      backgroundColor: value === opt.value ? '#2979c4' : 'white',
                      borderColor: value === opt.value ? '#2979c4' : '#e5e7eb',
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={{ fontSize: 28, marginBottom: 4 }}>{opt.icon}</Text>
                    <Text
                      className="font-semibold text-sm"
                      style={{ color: value === opt.value ? 'white' : '#6b7280' }}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          />

          <Controller
            control={control}
            name="plate"
            render={({ field: { onChange, onBlur, value } }) => (
              <FormField
                label={`Placa ${selectedVehicle === 'MOTORCYCLE' ? 'da moto' : 'do carro'} (opcional)`}
                placeholder="ABC1D23"
                autoCapitalize="characters"
                maxLength={8}
                onChangeText={(text) => onChange(text.toUpperCase())}
                onBlur={onBlur}
                value={value}
                error={errors.plate?.message}
              />
            )}
          />

          <TouchableOpacity
            className="rounded-2xl py-4 items-center mt-2"
            style={{ backgroundColor: '#2979c4' }}
            onPress={handleSubmit(onSubmit)}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading
              ? <ActivityIndicator color="#fff" />
              : <Text className="text-white font-bold text-base">Criar conta</Text>
            }
          </TouchableOpacity>

          <View className="flex-row justify-center mt-8 mb-4">
            <Text className="text-gray-400">Já tem uma conta? </Text>
            <Link href="/(auth)/login" asChild>
              <TouchableOpacity>
                <Text className="font-bold" style={{ color: '#2979c4' }}>Entrar</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
