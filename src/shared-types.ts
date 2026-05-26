// Mirror of backend src/schemas/index.ts (Zod-inferred types).
// When you change a schema on the backend, update the matching type here.

// ---- Auth ----

export type SetupBody = {
  name: string
  email: string
  password: string
}

export type SignupBody = {
  token: string
  name: string
  email: string
  password: string
  base_currency?: string
}

export type LoginBody = {
  email: string
  password: string
}

export type ForgotPasswordBody = {
  email: string
}

export type VerifyOtpBody = {
  email: string
  otp: string
}

export type ResetPasswordBody = {
  reset_token: string
  password: string
}

// ---- Profile ----

export type UpdateProfileBody = {
  name?: string
  base_currency?: string
}

export type ChangePasswordBody = {
  current_password: string
  new_password: string
}

// ---- Holdings ----

export type CreateHoldingBody = {
  asset_id: string
  custom_name?: string
  unit_label?: string
  tags?: string[]
  remarks?: string
}

export type UpdateHoldingBody = {
  custom_name?: string
  unit_label?: string
  tags?: string[]
  remarks?: string
  status?: string
}

// ---- Lots ----

export type CreateLotBody = {
  transaction_type: 'buy' | 'sell'
  quantity: string
  price_per_unit: string
  transaction_date: string
  notes?: string
}

// ---- Holding values ----

export type CreateHoldingValueBody = {
  value: string
  recorded_at?: string
  notes?: string
}

// ---- Connections ----

export type ConnectionRequestBody = {
  profile_code: string
}

export type ApproveConnectionBody = {
  access_level: 'view' | 'edit'
}

export type FamilyToggleBody = {
  include_in_family: boolean
}

// ---- Admin - invitations ----

export type CreateInvitationBody = {
  label?: string
  email?: string
  send_email?: boolean
}

// ---- Admin - assets ----

export type CreateAssetBody = {
  name: string
  currency: string
  unit_type: string
  update_mode: string
  data_type?: string
  symbol?: string
  cost_basis_mode: string
  locked_unit_cost?: string
}

export type UpdateAssetBody = {
  name?: string
  currency?: string
  data_type?: string
  symbol?: string
}

// ---- Admin - notifications ----

export type UpdateRoutingBody = {
  is_active: boolean
}
