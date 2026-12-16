import assert from 'node:assert/strict'
import {
  checkBrandVoice,
  polishCaption,
  replaceBan,
  replaceQuan,
} from '../lib/autopost/brand-voice'

// Bản nháp thật kiểu Hoàng Xuân: "bạn", "!", emoji, nói về "kết quả"
const bad =
  'Làn da sáng và đều màu hơn sau một buổi chăm sóc luôn là điều khiến cả đội ngũ tại Hoàng Xuân Beauty Spa & Salon thấy vui nhất. Bức ảnh hôm nay được chụp cận cảnh khuôn mặt khách hàng ngay sau khi hoàn tất liệu trình chăm sóc da tại spa.\n\nMỗi làn da có một tình trạng và nhu cầu riêng, vì vậy các bạn kỹ thuật viên luôn dành thời gian lắng nghe, quan sát kỹ rồi mới tư vấn các bước chăm sóc phù hợp. Chúng tôi tin rằng chăm sóc da không cần vội vàng, quan trọng là sự nhẹ nhàng, đúng cách và kiên trì.\n\nKết quả mỗi người có thể khác nhau tùy cơ địa và quá trình chăm sóc tại nhà. Nếu bạn đang băn khoăn về làn da của mình, hãy ghé Hoàng Xuân Beauty Spa & Salon để được trao đổi trực tiếp cùng đội ngũ nhé. Rất mong được đồng hành cùng bạn! 🌿'

const polished = polishCaption(bad)
assert.ok(!polished.includes('!'), 'bỏ dấu chấm than')
assert.ok(!polished.includes('🌿'), 'bỏ emoji')
assert.ok(!polished.includes('Nếu bạn'), 'không còn "bạn" gọi khách')
assert.ok(!polished.includes('cùng bạn'))
assert.ok(polished.includes('Nếu anh/chị đang băn khoăn'))
assert.ok(polished.includes('đồng hành cùng anh/chị.'))
assert.ok(polished.includes('các bạn kỹ thuật viên'), '"các bạn" giữ nguyên')
const check = checkBrandVoice(polished)
assert.equal(check.ok, false, 'còn "kết quả" thì phải bị từ chối để viết lại')
assert.ok(check.issues.some((i) => i.includes('kết quả')))

// Bản đã sửa tay đạt yêu cầu
const good =
  'Ảnh hôm nay ghi lại khuôn mặt của một khách hàng ngay sau buổi chăm sóc da tại Hoàng Xuân Beauty Spa & Salon ở Yên Định, Thanh Hóa.\n\nMỗi làn da có một tình trạng và nhu cầu riêng, nên kỹ thuật viên tại cơ sở luôn dành thời gian lắng nghe, quan sát kỹ rồi mới tư vấn các bước chăm sóc phù hợp. Cơ sở theo đuổi cách chăm sóc nhẹ nhàng và đúng với từng người.\n\nNếu anh/chị đang băn khoăn về làn da của mình, anh/chị có thể ghé cơ sở để trao đổi trực tiếp cùng đội ngũ.'
assert.deepEqual(checkBrandVoice(good), { ok: true, issues: [] })
assert.equal(polishCaption(good), good, 'bản đạt không bị đổi')

// Dấu câu và ký hiệu
assert.equal(polishCaption('Ghé cơ sở nhé!!! Hẹn gặp anh/chị!'), 'Ghé cơ sở nhé. Hẹn gặp anh/chị.')
assert.equal(polishCaption('Thật vậy sao?!'), 'Thật vậy sao?')
assert.equal(polishCaption('Không gian yên tĩnh — ánh sáng dịu – dễ chịu'), 'Không gian yên tĩnh, ánh sáng dịu, dễ chịu')
assert.equal(polishCaption('Dịch vụ tốt ✨ tại cơ sở #spa #depda'), 'Dịch vụ tốt tại cơ sở')
assert.equal(polishCaption('Gửi e-mail cho cơ sở'), 'Gửi e-mail cho cơ sở')

// "bạn" và "quán"
assert.equal(replaceBan('Bạn muốn thư giãn? Mời bạn ghé.'), 'Anh/chị muốn thư giãn? Mời anh/chị ghé.')
assert.equal(replaceBan('Rủ bạn bè đến cùng các bạn nhé'), 'Rủ bạn bè đến cùng các bạn nhé')
assert.equal(replaceBan('Bàn dành cho bạn'), 'Bàn dành cho anh/chị')
assert.equal(replaceQuan('Ghé quán của chúng tôi'), 'Ghé cơ sở của chúng tôi')
assert.equal(replaceQuan('Quán triệt tinh thần'), 'Quán triệt tinh thần')

// Cụm bị cấm
for (const s of ['Cơ sở cam kết hiệu quả', 'Trị dứt điểm nám', 'Giảm giá 20%', 'Chỉ 200k mỗi buổi', 'Hiệu quả 100%', 'Ảnh trước và sau', 'Gọi 0912 345 678', 'Spa tốt nhất khu vực']) {
  assert.equal(checkBrandVoice(s).ok, false, `phải bị từ chối: ${s}`)
}
assert.equal(checkBrandVoice('Anh/chị ghé cơ sở để được tư vấn.').ok, true)

console.log('test-brand-voice: OK')
