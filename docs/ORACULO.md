# Oráculo — sininho e publicidade

Dois canais separados. Não misture mensagem de produto com anúncio da barra.

Este painel (Forex Rendimento) só alcança o Oráculo cuja licença foi aceita neste servidor. Quem entrou pela AutoFintech não lê estes JSON.

## Sininho (marketing)

Admin: **Sininho Oráculo**.

JSON público (sem login, sem dado de conta):

`GET https://forexrendimento.com/api/oraculo/v1/notifications`

```json
{
  "messages": [
    {
      "id": "aviso-abc1",
      "title": "Atualização disponível",
      "body": "Consulte o canal oficial para atualizar.",
      "starts_at": "2026-11-04T00:00:00Z",
      "expires_at": "2026-11-18T00:00:00Z",
      "url": "https://exemplo.com/aviso",
      "media_url": "https://forexrendimento.com/uploads/aviso.png",
      "popup": true,
      "silent": false,
      "kind": "marketing"
    }
  ]
}
```

O Oráculo lê `id`, `title`, `body`, `starts_at`, `expires_at`, `url`, `media_url`, `popup`, `silent`, `kind`. Imagem (png, jpg, gif, webp) ou vídeo (mp4, webm). Teto: 30 mensagens, 100 KB.

## Publicidade (card da barra)

Admin: **Publicidade Oráculo**.

JSON público:

`GET https://forexrendimento.com/api/oraculo/v1/ads`

```json
{
  "ads": [
    {
      "id": "peca-abc1",
      "image_url": "https://forexrendimento.com/uploads/peca.webp",
      "url": "https://exemplo.com/oferta",
      "starts_at": "2026-11-04T00:00:00Z",
      "expires_at": "2026-11-18T00:00:00Z"
    }
  ]
}
```

Só imagem e link. Vídeo fica no sininho.

No Oráculo a barra mede 210 px no notebook, 220 px no monitor comum e cresce até 340 px no desktop. A imagem entra inteira, alinhada no topo, sem corte. A prévia do admin usa os 220 px do monitor comum.

## No programa

O Oráculo autenticado na Forex Rendimento consulta estes dois endereços. O autenticado na AutoFintech consulta o outro servidor. Indicador, sem licença, não consulta nenhum.
