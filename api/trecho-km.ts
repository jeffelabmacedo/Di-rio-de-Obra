export default async function handler(req: any, res: any) {
  const { lng, lat, sgRodovia = 'SC156', cdTrecho = '1' } = req.query || {};

  if (!lng || !lat) {
    return res.status(400).json({ error: 'Parâmetros lat e lng são obrigatórios.' });
  }

  const url =
    `https://geo.sie.sc.gov.br/api/trecho_km.php` +
    `?lng=${encodeURIComponent(String(lng))}` +
    `&lat=${encodeURIComponent(String(lat))}` +
    `&sgRodovia=${encodeURIComponent(String(sgRodovia))}` +
    `&cdTrecho=${encodeURIComponent(String(cdTrecho))}`;

  try {
    const resposta = await fetch(url, { method: 'GET' });
    const texto = await resposta.text();

    if (!resposta.ok) {
      return res.status(resposta.status).json({ error: `SIE HTTP ${resposta.status}`, raw: texto });
    }

    try {
      const json = JSON.parse(texto);
      return res.status(200).json(json);
    } catch {
      return res.status(200).send(texto);
    }
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'Falha ao consultar geo.sie.sc.gov.br' });
  }
}