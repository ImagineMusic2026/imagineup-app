/** A versão mínima de cada sistema (`GET /app/version`, seção 43); `null` é sem mínimo. */
export interface MinimumVersion {
  android: string | null;
  ios: string | null;
}
