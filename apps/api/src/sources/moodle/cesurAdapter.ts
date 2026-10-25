import type { AppConfig } from '../../config';
import type { SecretStore } from '../../security/secretStore';
import { MoodleAdapter } from './moodleAdapter';

/**
 * CESUR = Moodle (campusonline20XX.cesurformacion.com) con login Office 365 y servicio móvil habilitado.
 * Toda la lógica vive en MoodleAdapter; aquí solo está la configuración específica de CESUR.
 * Si CESUR cambia de dominio cada curso, basta con actualizar CESUR_BASE_URL.
 */
export class CesurAdapter extends MoodleAdapter {
  constructor(cfg: AppConfig['cesur'], secrets: SecretStore) {
    super(
      {
        id: 'cesur',
        displayName: 'CESUR Campus Online',
        baseUrl: cfg.baseUrl,
        browserChannel: cfg.browserChannel,
        includePrivateMessages: cfg.includePrivateMessages,
      },
      secrets,
    );
  }
}
