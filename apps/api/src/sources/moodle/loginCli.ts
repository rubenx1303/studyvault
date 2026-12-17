// CLI: `npm run cesur:login` → abre una ventana de Edge para que inicies sesión en tu campus.
// Modo web (por defecto): la sesión queda en un perfil local (data/browser-profile/cesur, fuera de Git).
// `npm run cesur:login -- --logout` borra la sesión/token local.
import { config } from '../../config';
import { SecretStore } from '../../security/secretStore';
import { CesurAdapter } from './cesurAdapter';
import { CesurWebAdapter } from './cesurWebAdapter';

const adapter =
  config.cesur.access === 'api'
    ? new CesurAdapter(config.cesur, new SecretStore(config.paths.secrets))
    : new CesurWebAdapter(config.cesur, config.paths.data);

if (process.argv.includes('--zoom') && adapter instanceof CesurWebAdapter) {
  await adapter.zoomLogin((m) => console.log(`• ${m}`));
  process.exit(0);
} else if (process.argv.includes('--logout')) {
  await adapter.logout();
  console.log('Sesión local del campus eliminada.');
} else {
  await adapter.login((m) => console.log(`• ${m}`));
  console.log('• Listo: ya puedes sincronizar desde StudyVault.');
  process.exit(0);
}
