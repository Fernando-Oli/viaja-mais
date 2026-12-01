/**
 * Respostas da SerpApi no formato da documentação (google_flights e
 * google_hotels, consultada em 01/12/2026), reduzidas ao que a Avori lê.
 * Cada lista traz itens quebrados de propósito, para provar que um item ruim
 * é descartado sem derrubar os outros.
 */

export const RESPOSTA_VOOS = {
  search_metadata: { status: "Success" },
  best_flights: [
    {
      flights: [
        {
          departure_airport: { name: "Aeroporto Internacional de Guarulhos", id: "GRU", time: "2026-12-20 22:10" },
          arrival_airport: { name: "Aeroporto Humberto Delgado", id: "LIS", time: "2026-12-21 11:50" },
          duration: 580,
          airline: "TAP Air Portugal",
          airline_logo: "https://www.gstatic.com/flights/airline_logos/70px/TP.png",
          flight_number: "TP 82",
        },
      ],
      total_duration: 580,
      price: 4321,
      type: "Round trip",
      airline_logo: "https://www.gstatic.com/flights/airline_logos/70px/TP.png",
      departure_token: "tok-1",
    },
    {
      flights: [
        {
          departure_airport: { name: "Guarulhos", id: "GRU", time: "2026-12-20 16:05" },
          arrival_airport: { name: "Adolfo Suárez Madrid–Barajas", id: "MAD", time: "2026-12-21 06:20" },
          duration: 615,
          airline: "Iberia",
          airline_logo: "javascript:alert(1)",
        },
        {
          departure_airport: { name: "Adolfo Suárez Madrid–Barajas", id: "MAD", time: "2026-12-21 08:00" },
          arrival_airport: { name: "Aeroporto Humberto Delgado", id: "LIS", time: "2026-12-21 08:15" },
          duration: 75,
          airline: "Iberia",
        },
      ],
      layovers: [{ duration: 100, name: "Adolfo Suárez Madrid–Barajas", id: "MAD" }],
      total_duration: 790,
      price: 3589.6,
      type: "Round trip",
    },
  ],
  other_flights: [
    // Sem preço: descartado.
    {
      flights: [
        {
          departure_airport: { id: "GRU", time: "2026-12-20 10:00" },
          arrival_airport: { id: "LIS", time: "2026-12-20 23:00" },
          airline: "LATAM",
        },
      ],
      total_duration: 600,
    },
    // Horário fora do formato: descartado.
    {
      flights: [{ departure_airport: { id: "GRU", time: "amanhã" }, arrival_airport: { id: "LIS", time: "2026-12-21 08:00" }, airline: "Azul" }],
      total_duration: 600,
      price: 3000,
    },
    {
      flights: [
        {
          departure_airport: { id: "GRU", time: "2026-12-20 09:00" },
          arrival_airport: { id: "LIS", time: "2026-12-20 23:45" },
          airline: "LATAM",
          airline_logo: "https://www.gstatic.com/flights/airline_logos/70px/LA.png",
        },
      ],
      total_duration: 525,
      price: 5100,
    },
  ],
  price_insights: { lowest_price: 3590, price_level: "low", typical_price_range: [3900, 5600] },
}

export const RESPOSTA_HOTEIS = {
  search_metadata: { status: "Success" },
  properties: [
    {
      type: "hotel",
      name: "Hotel Avenida Palace",
      link: "https://www.hotelavenidapalace.pt/",
      property_token: "prop-1",
      overall_rating: 4.6,
      reviews: 3021,
      extracted_hotel_class: 5,
      rate_per_night: { lowest: "R$ 1.250", extracted_lowest: 1250 },
      total_rate: { lowest: "R$ 8.750", extracted_lowest: 8750 },
      images: [{ thumbnail: "https://lh3.googleusercontent.com/hotel-1", original_image: "https://exemplo.pt/1.jpg" }],
    },
    {
      type: "vacation rental",
      name: "Apartamento na Alfama",
      link: "http://inseguro.example/alfama",
      overall_rating: 4.2,
      reviews: 1,
      rate_per_night: { lowest: "R$ 410", extracted_lowest: 410 },
      images: [{ thumbnail: "data:image/png;base64,AAAA" }],
    },
    // Sem preço para as datas: descartado.
    { type: "hotel", name: "Hotel Lotado", property_token: "prop-3", overall_rating: 4.9 },
    // Sem nome: descartado.
    { type: "hotel", name: " ", rate_per_night: { extracted_lowest: 300 } },
  ],
}
