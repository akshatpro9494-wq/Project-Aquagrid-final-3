import type { DatasetBundle, IncidentSource, Provenance } from '../../data/types';
import { deriveStatus } from '../../engine';
import type { Language } from '../../i18n';
import { formatDateTime } from '../../utils/format';

export interface LocalHelpAnswer {
  text: string;
  provenances: Provenance[];
  sources: IncidentSource[];
}

/**
 * Deterministic offline local help responder grounded directly in the loaded
 * Jabalpur seed dataset (`incidents.json`, `plants.json`, `tanks.json`, `zones.json`).
 * Replaced/augmented by server-side `/api/chat` in Stage 5.
 */
export function buildLocalHelpAnswer(
  query: string,
  data: DatasetBundle | null,
  language: Language,
  nowIso: string,
): LocalHelpAnswer {
  const q = query.trim().toLowerCase();

  if (!data) {
    return {
      text:
        language === 'hi'
          ? 'जबलपुर डेटासेट अभी लोड हो रहा है। कृपया कुछ क्षण बाद पुनः प्रयास करें।'
          : 'The Jabalpur dataset is still loading. Please try again in a moment.',
      provenances: [],
      sources: [],
    };
  }

  // 1. Sadar / Chaupati query
  if (
    q.includes('sadar') ||
    q.includes('chaupati') ||
    q.includes('katanga') ||
    q.includes('सदर') ||
    q.includes('चौपाटी') ||
    q.includes('अपुष्ट') ||
    q.includes('unconfirmed')
  ) {
    const inc = data.incidents.find((i) => i.id === 'inc-sadar-chaupati-2026-12-06');
    if (inc) {
      const status = deriveStatus(inc, nowIso);
      return {
        text:
          language === 'hi'
            ? `${inc.summary.hi} वर्तमान स्थिति '${status}' के रूप में निकाली गई है क्योंकि अपेक्षित बहाली समय (${formatDateTime(inc.expectedRestoreAt, 'hi')}) बिना सत्यापित बहाली पुष्टि के बीत चुका है (अंतिम रिपोर्ट: ${formatDateTime(inc.lastReportedAt, 'hi')})। कटंगा टंकी के लिए कोई हालिया बाधा दर्ज नहीं है, लेकिन रिपोर्ट न होने का अर्थ लाइव आपूर्ति की पुष्टि नहीं है।`
            : `${inc.summary.en} Its derived status is currently "${status}" because the expected restoration window (${formatDateTime(inc.expectedRestoreAt, 'en')}) passed without a verified restoration confirmation (last reported ${formatDateTime(inc.lastReportedAt, 'en')}). Katanga tank has no recent disruption report, though absence of a report never confirms live water flow.`,
        provenances: ['VERIFIED_PUBLIC', 'MODEL_OUTPUT'],
        sources: inc.sources,
      };
    }
  }

  // 2. Ramnagra Sept 2026 query
  if (
    q.includes('ramnagra') ||
    q.includes('sept') ||
    q.includes('sep') ||
    q.includes('2026') ||
    q.includes('valve') ||
    q.includes('leak') ||
    q.includes('रमनगरा') ||
    q.includes('सितंबर') ||
    q.includes('वाल्व')
  ) {
    const inc1 = data.incidents.find((i) => i.id === 'inc-ramnagra-valve-2026-09-25');
    const inc2 = data.incidents.find((i) => i.id === 'inc-ramnagra-second-leak-2026-09-27');
    const inc3 = data.incidents.find((i) => i.id === 'inc-khajri-khiria-excavation-2026-09-30');
    const sources = [
      ...(inc1?.sources ?? []),
      ...(inc2?.sources ?? []),
      ...(inc3?.sources ?? []),
    ];
    return {
      text:
        language === 'hi'
          ? '25–27 सितंबर 2026 के दौरान रमनगरा राइजिंग मेन पर 1200 मिमी बटरफ्लाई वाल्व मरम्मत के लिए 26 सितंबर की शाम से 27 सितंबर की सुबह तक आपूर्ति बंद करने की सूचना दी गई थी। 27 सितंबर को परीक्षण के दौरान दूसरा रिसाव मिला जिससे 19 टंकियाँ खाली रहीं (आप मानचित्र पर "सितंबर 2026 रीप्ले" में इसे देख सकते हैं)। इसके बाद 30 सितंबर को खजरी-खिरिया बाईपास के पास खुदाई से मुख्य लाइन क्षतिग्रस्त हुई जिससे 6 टंकियाँ प्रभावित हुईं।'
          : 'Between 25 and 27 Sep 2026, a 1200 mm butterfly valve repair on the Ramnagra rising main suspended supply from the evening of 26 Sep until 27 Sep morning. During testing on 27 Sep, a second leak was detected leaving 19 overhead tanks empty (you can step through all 3 stages in the Map Replay bar). Separately, road excavation near the Khajri-Khiria bypass damaged the main on 30 Sep, affecting 6 tanks.',
      provenances: ['VERIFIED_PUBLIC'],
      sources,
    };
  }

  // 3. Tanker allocation / priority formula query
  if (
    q.includes('tanker') ||
    q.includes('priorit') ||
    q.includes('allocat') ||
    q.includes('fair') ||
    q.includes('gini') ||
    q.includes('टैंकर') ||
    q.includes('प्राथमिकता') ||
    q.includes('आवंटन')
  ) {
    const totalPerRound = data.tankers.reduce((sum, t) => sum + t.capacityL, 0);
    return {
      text:
        language === 'hi'
          ? `AquaGrid हर टैंकर ट्रिप को एक-एक कर सर्वोच्च प्राथमिकता वाले क्षेत्र को आवंटित करता है: Priority = (P × S × D × V × E) / (1 + R / R_ref), जहाँ P जनसंख्या, S गंभीरता (≥1), D अवधि कारक (1 + घंटे/24), V संवेदनशीलता (≥1), E आवश्यक सेवा भार (≥1), R पहले प्राप्त पानी (ली./व्यक्ति) और R_ref लक्ष्य (डिफ़ॉल्ट 15 ली./व्यक्ति) है। हर ट्रिप के बाद R पुनः गणना होती है। कुल आवंटित पानी कभी उपलब्ध बेड़े (${data.tankers.length} मॉडल टैंकर, ${totalPerRound.toLocaleString('hi-IN')} ली./राउंड) से अधिक नहीं होता।`
          : `AquaGrid dispatches tankers greedily one trip at a time using Priority = (P × S × D × V × E) / (1 + R / R_ref), where P is affected population, S is severity (≥1), D is duration factor (1 + hours/24), V is vulnerability (≥1), E is essential-service weight (≥1 so zones without hospitals are never zeroed out), R is litres/person already received, and R_ref is the target (default 15 L/person). R and Priority recompute after every trip, and total allocated water never exceeds available fleet supply (${data.tankers.length} modeled tankers, ${totalPerRound.toLocaleString('en-IN')} L/round).`,
      provenances: ['MODEL_OUTPUT', 'SYNTHETIC'],
      sources: [],
    };
  }

  // 4. Data reliability / provenance / coordinates query
  if (
    q.includes('reliab') ||
    q.includes('provenance') ||
    q.includes('synthetic') ||
    q.includes('trust') ||
    q.includes('sensor') ||
    q.includes('safe') ||
    q.includes('drink') ||
    q.includes('विश्वसनीय') ||
    q.includes('स्रोत') ||
    q.includes('कृत्रिम') ||
    q.includes('पीने')
  ) {
    const unlocatedTanks = data.tanks.filter((t) => t.lat === null || t.lng === null).length;
    return {
      text:
        language === 'hi'
          ? `AquaGrid में कोई लाइव SCADA या पाइप प्रेशर सेंसर नहीं जुड़ा है। संयंत्र क्षमता (${data.plants.length} संयंत्र) और ${data.incidents.length} घटना रिपोर्ट VERIFIED_PUBLIC हैं, जबकि टंकी क्षमता, जनसंख्या, भार, लिंक और टैंकर बेड़ा SYNTHETIC योजना मान हैं। ${unlocatedTanks} टंकियों के निर्देशांक अनिर्धारित हैं। अंतिम अपडेट: ${formatDateTime(data.meta.lastSuccessfulRefresh, 'hi')}। यह ऐप कभी पानी के पीने योग्य होने की पुष्टि नहीं करता।`
          : `AquaGrid is not connected to live SCADA or pipe pressure sensors. Plant capacities (${data.plants.length} plants) and ${data.incidents.length} public incident reports are VERIFIED_PUBLIC, while tank capacities, zone populations, weights, graph edges, and the tanker fleet are SYNTHETIC planning inputs. ${unlocatedTanks} of ${data.tanks.length} tanks have unlocated coordinates and appear in the Unlocated Places drawer. Last dataset refresh: ${formatDateTime(data.meta.lastSuccessfulRefresh, 'en')}. AquaGrid never certifies water safe to drink.`,
      provenances: ['VERIFIED_PUBLIC', 'SYNTHETIC'],
      sources: [],
    };
  }

  // 5. Specific tank / zone / plant name match
  const matchedZone = data.zones.find(
    (z) =>
      q.includes(z.name.en.toLowerCase().replace(' zone', '')) ||
      q.includes(z.id.replace('zone-', '').replace(/-/g, ' ')) ||
      q.includes(z.name.hi.replace(' क्षेत्र', '')),
  );
  if (matchedZone) {
    const tank = data.tanks.find((t) => t.id === matchedZone.tankId);
    const plant = tank?.plantId
      ? data.plants.find((p) => p.id === tank.plantId)
      : null;
    const related = data.incidents
      .filter((i) => i.affectedTankIds.includes(matchedZone.tankId))
      .sort((a, b) => Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt));
    const latest = related[0] ?? null;
    const status = deriveStatus(latest, nowIso);
    return {
      text:
        language === 'hi'
          ? `${matchedZone.name.hi} की टंकी ${tank?.name.hi ?? matchedZone.tankId} है (${plant ? `संयंत्र: ${plant.name.hi}` : 'अपस्ट्रीम संयंत्र मैप नहीं / छावनी क्षेत्र'})। वर्तमान स्थिति: ${status}। कुल दर्ज घटनाएँ: ${related.length}${latest ? ` (नवीनतम: ${latest.title.hi}, ${formatDateTime(latest.lastReportedAt, 'hi')})` : ''}। अनुमानित जनसंख्या: ${matchedZone.estimatedPopulation.toLocaleString('hi-IN')} (SYNTHETIC)।`
          : `${matchedZone.name.en} is linked to ${tank?.name.en ?? matchedZone.tankId} tank (${plant ? `upstream plant: ${plant.name.en}` : 'unmapped upstream plant / Cantonment area'}). Derived status: "${status}". Recorded public incidents: ${related.length}${latest ? ` (latest: ${latest.title.en}, reported ${formatDateTime(latest.lastReportedAt, 'en')})` : ''}. Modeled population: ${matchedZone.estimatedPopulation.toLocaleString('en-IN')} (SYNTHETIC).`,
      provenances: latest
        ? ['VERIFIED_PUBLIC', 'SYNTHETIC', 'MODEL_OUTPUT']
        : ['SYNTHETIC', 'MODEL_OUTPUT'],
      sources: latest?.sources ?? [],
    };
  }

  // 6. Default helpful summary
  const totalMld = data.plants.reduce((s, p) => s + p.capacityMld, 0);
  return {
    text:
      language === 'hi'
        ? `यह ऑफ़लाइन स्थानीय सहायता मोड है (जब /api/chat पर Claude API उपलब्ध न हो)। वर्तमान डेटासेट में ${data.plants.length} संयंत्र (${totalMld} MLD, VERIFIED_PUBLIC), ${data.tanks.length} टंकियाँ/क्षेत्र और ${data.incidents.length} सार्वजनिक घटना रिपोर्ट लोड हैं। आप सदर/चौपाटी स्थिति, सितंबर 2026 रमनगरा संकट, किसी विशेष मोहल्ले (जैसे मेडिकल या राइट टाउन), टैंकर प्राथमिकता सूत्र, या डेटा विश्वसनीयता के बारे में पूछ सकते हैं।`
        : `Offline grounded help is active using the cached Jabalpur dataset (${data.plants.length} treatment plants · ${totalMld} MLD rated, VERIFIED_PUBLIC; ${data.tanks.length} overhead tanks/zones; ${data.incidents.length} public incident reports). Ask about Sadar/Chaupati, the Sept 2026 Ramnagra outage, a specific locality (such as Medical or Wright Town), tanker priority scoring, or data reliability. AquaGrid never certifies drinking-water safety.`,
    provenances: ['VERIFIED_PUBLIC', 'SYNTHETIC'],
    sources: [],
  };
}
