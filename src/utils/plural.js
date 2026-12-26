import { t } from '../i18n/index.js';

// Italian and English both have one singular and one plural form.
export const plural = (count, one, many, values = {}) => t(Number(count) === 1 ? one : many, { count, ...values });
