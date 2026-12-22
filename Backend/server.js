import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { isValidEmail, isPlainName, getProjectLabel, getTimelineLabel, createRateLimiter, isHoneypotTriggered, getClientIp } from './lib/validation.js';
import { notifierCerveau } from './lib/cerveau.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

const JWT_PRIVATE_KEY_PATH = process.env.JWT_PRIVATE_KEY_PATH || (process.env.NODE_ENV === 'production' ? '/app/secrets/jwt_private_key.pem' : join(__dirname, '..', '..', 'Email-Service', 'secrets', 'jwt_private_key.pem'));
const EMAIL_SERVICE_URL = process.env.EMAIL_SERVICE_URL || 'http://email-service.email-service.svc.cluster.local:8080';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'enzomonnetmata@gmail.com';
// Copie des demandes dans l'inbox du second cerveau (facultatif : sans ces variables, rien n'est envoyé)
const CERVEAU_WEBHOOK_URL = process.env.CERVEAU_WEBHOOK_URL || '';
const CERVEAU_WEBHOOK_SECRET = process.env.CERVEAU_WEBHOOK_SECRET || '';

app.use(cors({
  origin: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : ['https://zenixweb.fr', 'https://www.zenixweb.fr', 'http://localhost:5173'],
  credentials: true
}));

app.use(express.json({ limit: '10kb' }));

// `trust proxy` reste volontairement désactivé : il ferait retenir à Express
// l'entrée la plus à gauche de X-Forwarded-For, valeur que le client contrôle.
// L'identification du visiteur passe par getClientIp() (voir lib/validation.js).

// 5 demandes de contact par heure et par IP. Un prospect légitime en envoie une,
// éventuellement deux s'il se trompe ; au-delà c'est un script.
const contactRateLimit = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 5 });

function generateJWTToken() {
  try {
    const privateKey = readFileSync(JWT_PRIVATE_KEY_PATH, 'utf8');
    return jwt.sign(
      {
        project: 'enzo',
        permissions: ['send_email'],
      },
      privateKey,
      {
        algorithm: 'RS256',
        issuer: 'email-service',
        expiresIn: '1h',
      }
    );
  } catch (error) {
    throw new Error(`JWT generation failed: ${error.message}`);
  }
}


async function sendEmailToService(templateId, toEmail, toName, variables) {
  const token = generateJWTToken();
  
  const response = await fetch(`${EMAIL_SERVICE_URL}/api/v1/send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      template_id: templateId,
      to_email: toEmail,
      to_name: toName,
      project: 'enzo',
      variables: variables,
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  return await response.json();
}

app.post('/api/send-contact', async (req, res) => {
  try {
    const { from_name, from_email, phone, company, project, budget, timeline, message, website } = req.body;

    // Honeypot : `website` est un champ invisible du formulaire. S'il est rempli,
    // c'est un bot. On renvoie un succès factice pour ne pas lui signaler que le
    // filtre existe, et on n'envoie évidemment aucun email.
    if (isHoneypotTriggered(website)) {
      console.warn('Honeypot triggered, dropping submission');
      return res.json({ success: true });
    }

    if (!contactRateLimit(getClientIp(req))) {
      console.warn('Rate limit exceeded for contact form');
      return res.status(429).json({
        error: 'Trop de demandes envoyées. Merci de réessayer dans une heure ou de m\'écrire directement à contact@zenixweb.fr.'
      });
    }

    console.log('Received contact form data:', {
      has_name: !!from_name,
      has_email: !!from_email,
      has_phone: !!phone,
      has_message: !!message,
      has_project: !!project,
      has_timeline: !!timeline
    });

    // Le téléphone n'est plus exigé : beaucoup de prospects renoncent à un
    // formulaire qui l'impose, et une adresse email suffit à répondre. Le champ
    // reste proposé, en facultatif — le formulaire et la politique de
    // confidentialité doivent rester alignés sur ce point.
    if (!from_name || !from_email || !message || !project || !timeline) {
      console.error('Missing required fields:', {
        from_name: !!from_name,
        from_email: !!from_email,
        message: !!message,
        project: !!project,
        timeline: !!timeline
      });
      return res.status(400).json({ error: 'Missing required fields' });
    }

    if (!isValidEmail(from_email)) {
      // On ne journalise pas l'adresse elle-même : c'est une donnée personnelle
      // et les logs du cluster sont moins protégés que la boîte mail.
      console.error('Invalid email format received');
      return res.status(400).json({ error: 'Invalid email address' });
    }

    const adminVariables = {
      from_name,
      from_email,
      phone: phone || 'Non renseigné',
      company: company || '',
      project_label: getProjectLabel(project),
      budget: budget || '',
      timeline_label: getTimelineLabel(timeline),
      message,
      date: new Date().toLocaleString('fr-FR', { 
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    };

    await sendEmailToService('admin-notification', ADMIN_EMAIL, 'Enzo', adminVariables);

    // La demande arrive toujours ; seul l'accusé de réception est retenu si le nom est suspect.
    if (isPlainName(from_name)) {
      await sendEmailToService('contact', from_email, from_name, {
        message: 'Votre demande a bien été reçue.'
      });
    }

    // Sans attendre : un cerveau injoignable ne doit ni ralentir ni faire échouer le formulaire.
    notifierCerveau(CERVEAU_WEBHOOK_URL, CERVEAU_WEBHOOK_SECRET, {
      from_name, from_email, phone, company,
      project: getProjectLabel(project), budget, timeline: getTimelineLabel(timeline), message,
    }).catch((err) => console.error('Cerveau webhook failed:', err.message));

    // Une notification Gotify partait aussi ici. Le service a été arrêté : le
    // code, les variables d'environnement et la mention dans la politique de
    // confidentialité ont été retirés ensemble. L'email envoyé à ADMIN_EMAIL
    // juste au-dessus reste le canal d'alerte d'une nouvelle demande.
    res.json({ success: true });
  } catch (error) {
    console.error('Error sending contact email:', error);
    res.status(500).json({ error: 'Failed to send email' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log('Environment:', {
    NODE_ENV: process.env.NODE_ENV,
    email_service_url: EMAIL_SERVICE_URL,
    admin_email: ADMIN_EMAIL
  });
});
