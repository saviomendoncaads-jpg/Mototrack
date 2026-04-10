import { forwardRef } from 'react'
import { Text, TextInput, TextInputProps, View } from 'react-native'

interface FormFieldProps extends TextInputProps {
  label: string
  error?: string
}

export const FormField = forwardRef<TextInput, FormFieldProps>(
  ({ label, error, ...props }, ref) => {
    return (
      <View className="mb-4">
        <Text className="text-gray-600 text-sm font-medium mb-1">{label}</Text>
        <TextInput
          ref={ref}
          className={[
            'bg-white rounded-xl px-4 py-3 text-gray-800 text-base border',
            error ? 'border-red-400' : 'border-gray-200',
          ].join(' ')}
          placeholderTextColor="#9ca3af"
          style={{
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.04,
            shadowRadius: 3,
            elevation: 1,
          }}
          {...props}
        />
        {error ? <Text className="text-red-400 text-xs mt-1">{error}</Text> : null}
      </View>
    )
  },
)

FormField.displayName = 'FormField'
