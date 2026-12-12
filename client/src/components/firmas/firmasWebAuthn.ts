export interface DescripcionCredencialWebAuthn {
  id: string;
  type: "public-key";
  transports?: AuthenticatorTransport[];
}

export interface OpcionesRegistroWebAuthn {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: DescripcionCredencialWebAuthn[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

export interface OpcionesAutenticacionWebAuthn {
  challenge: string;
  timeout?: number;
  rpId?: string;
  allowCredentials?: DescripcionCredencialWebAuthn[];
  userVerification?: UserVerificationRequirement;
}

export function decodificarBase64Url(valor: string): ArrayBuffer {
  const base64 = valor.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const buffer = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) buffer[i] = bytes.charCodeAt(i);
  return buffer.buffer;
}

export function codificarBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function opcionesNativasDeRegistro(
  options: OpcionesRegistroWebAuthn
): PublicKeyCredentialCreationOptions {
  return {
    ...options,
    challenge: decodificarBase64Url(options.challenge),
    user: { ...options.user, id: decodificarBase64Url(options.user.id) },
    excludeCredentials: options.excludeCredentials?.map((credencial) => ({
      ...credencial,
      id: decodificarBase64Url(credencial.id),
    })),
  };
}

export function opcionesNativasDeAutenticacion(
  options: OpcionesAutenticacionWebAuthn
): PublicKeyCredentialRequestOptions {
  return {
    ...options,
    challenge: decodificarBase64Url(options.challenge),
    allowCredentials: options.allowCredentials?.map((credencial) => ({
      ...credencial,
      id: decodificarBase64Url(credencial.id),
    })),
  };
}

export function respuestaDeRegistro(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: codificarBase64Url(credential.rawId),
    type: credential.type,
    response: {
      attestationObject: codificarBase64Url(response.attestationObject),
      clientDataJSON: codificarBase64Url(response.clientDataJSON),
      transports: response.getTransports?.(),
    },
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}

export function respuestaDeAutenticacion(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: codificarBase64Url(credential.rawId),
    type: credential.type,
    response: {
      authenticatorData: codificarBase64Url(response.authenticatorData),
      clientDataJSON: codificarBase64Url(response.clientDataJSON),
      signature: codificarBase64Url(response.signature),
      userHandle: response.userHandle ? codificarBase64Url(response.userHandle) : undefined,
    },
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}

export function metodosDeFirma(tieneCredencial: boolean): ("webauthn" | "dibujada")[] {
  return tieneCredencial ? ["webauthn", "dibujada"] : ["dibujada"];
}

export function crearGuardiaDeAccion() {
  let enCurso = false;
  return {
    iniciar() {
      if (enCurso) return false;
      enCurso = true;
      return true;
    },
    liberar() {
      enCurso = false;
    },
  };
}
