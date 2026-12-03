import { TextField, type TextFieldProps } from './TextField';

export type AccountFieldProps = Omit<TextFieldProps, 'autoComplete' | 'autoCapitalize' | 'autoCorrect' | 'keyboardType' | 'inputMode'>;

/**
 * The one box for "email, phone number or username" (sign in with a password, approve on another device, Can't sign
 * in?). It is the text field from the one control definition, set up so browsers and password managers fill the
 * account name. A box for a username alone is always HandleField.
 */
export function AccountField(props: AccountFieldProps) {
  return <TextField {...props} autoComplete="username" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" inputMode="email" />;
}
