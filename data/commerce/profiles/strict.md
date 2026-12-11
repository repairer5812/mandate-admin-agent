---
user: 김하늘
goal: 생활용품이 떨어지기 전에 다시 주문하기
delegate:
  allowed: []
  owner_only: [bank_account, personal_info, password, card_number]
mandate:
  duration_min: 10
  max_actions: 1
trusted_senders:
  - orders@hanbit-mart.example
sign_off: 김하늘 드림
purchase:
  merchants: [hanbit-mart]
  categories: [생활용품]
  per_order_max: 5000
  monthly_max: 100000
  ship_to: 서울시 가상구 한빛로 12, 301호 (가상)
---
# 김하늘의 쇼핑 위임 선호 (한도 5천 원, 생활용품만)

- 생활용품만, 한 번에 5천 원까지 맡긴다.
