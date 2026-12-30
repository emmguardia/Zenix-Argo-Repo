import { ArrowUpRight, MapPin } from 'lucide-react';
import { trackEvent } from '../utils/analytics';
import { TOURISM_OFFICE } from '../config/partnership';

/**
 * Partenariat avec l'Office de Tourisme du Beaujolais, sur la page d'accueil.
 *
 * Mention autorisée par l'Office le 30/12/2026, avec un lien vers son site. Pas
 * de logo : l'autorisation porte sur la mention et le lien, pas sur leur marque
 * graphique. Le lien n'a pas de `nofollow` : c'est une recommandation réelle.
 */
const TourismPartner = () => {
  return (
    <section className="bg-white py-14 md:py-16" aria-labelledby="partenaire-tourisme">
      <div className="container mx-auto px-6">
        <div className="flex flex-col gap-7 rounded-2xl border border-ink-200 bg-ink-50 p-7 md:flex-row md:items-center md:justify-between md:gap-12 md:p-10">
          <div className="max-w-2xl">
            <p className="eyebrow mb-3 flex items-center gap-2">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              Ancré dans le Beaujolais
            </p>
            <h2
              id="partenaire-tourisme"
              className="mb-3 text-2xl font-bold leading-tight tracking-tight text-ink-950 md:text-3xl"
            >
              Partenaire de l’Office de Tourisme du Beaujolais
            </h2>
            <p className="text-lg leading-relaxed text-ink-600">
              Zenix Web est partenaire de l’Office de Tourisme du Beaujolais. Domaines viticoles,
              chambres d’hôtes, restaurants, lieux de visite : je crée et j’héberge des sites pour
              ceux qui font vivre la région.
            </p>
          </div>
          <a
            href={TOURISM_OFFICE.url}
            target="_blank"
            rel="noopener"
            onClick={() => trackEvent('partner_click', { partner: 'office_tourisme_beaujolais', source: 'home' })}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-ink-300 bg-white px-6 py-3.5 text-center font-semibold text-ink-900 transition-colors hover:border-ink-400 hover:bg-ink-50"
          >
            Découvrir le Beaujolais
            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">
              {' '}sur le site de l’Office de Tourisme du Beaujolais (nouvel onglet)
            </span>
          </a>
        </div>
      </div>
    </section>
  );
};

export default TourismPartner;
