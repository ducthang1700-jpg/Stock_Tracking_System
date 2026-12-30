# Thắng's Platform — bảng giá chứng khoán real-time của riêng bạn

Web chạy trên máy bạn, nối WebSocket DNSE bằng SDK chính thức (`dnse-sdk-openapi`):

- Bảng giá nhảy màu theo quy ước trần / sàn / tham chiếu / tăng / giảm
- Thẻ chỉ số (VNINDEX, VN30, ...)
- Biểu đồ nến (1p, 5p, 15p, 1 giờ, ngày) kèm khối lượng, và sổ lệnh 3 bước giá
- Thêm / xoá mã ngay trên web (danh sách lưu trong `watchlist.json`)
- **Màn hình "Kết nối DNSE" ngay trên web**: nhập key, chọn môi trường, kết nối, ngắt, đổi hoặc xoá key
- **Cột Điểm (-100..+100)**: chấm điểm kỹ thuật theo quy tắc, giải thích được từng thành phần (không dùng AI/token)
- **Mô hình học máy kiểm định ngoài mẫu**: chỉ được tính vào điểm khi chứng minh được lợi thế thống kê

**Chỉ đọc dữ liệu thị trường.** App không có chức năng đặt lệnh và không dùng trading token / OTP. Điều này được
**khoá bằng code**, không chỉ là lời hứa: mọi đối tượng SDK đều đi qua `readonly.py`, chỉ cho gọi các hàm nhận giá
(`subscribe_*`, `get_ohlc`); gọi hàm khác (đặt/sửa/huỷ lệnh, tài khoản...) sẽ bị chặn bằng `PermissionError`. File
`tests/test_readonly.py` kiểm tra mã nguồn không chứa định danh giao dịch và lớp chặn hoạt động. Trên giao diện có
nhãn "🔒 Chỉ dữ liệu thị trường". Khi tạo API key trên EntradeX, bạn cũng nên chỉ dùng key dành cho dữ liệu, đừng cấp thêm quyền giao dịch nếu DNSE cho tách quyền.

## Cách chạy (Windows)

Cần Python 3.10+ (tải tại python.org, nhớ tick "Add Python to PATH").

```bat
cd dnse-board
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8080
```

Mở trình duyệt vào <http://127.0.0.1:8080>. Lần đầu chưa có key, hộp thoại **Kết nối DNSE** sẽ tự hiện
(không cần sửa file `.env`). Từ lần sau có thể bấm đúp `start.bat`. Muốn đổi cổng, sửa dòng `set PORT=8080` ở đầu file `start.bat`.

Muốn xem thử giao diện khi chưa có key hoặc ngoài giờ giao dịch: bấm **Dùng dữ liệu demo** trong hộp thoại
(dữ liệu giả lập, có nhãn DEMO rõ ràng).

## Kết nối DNSE trên web

**Lấy API Key** (theo [hướng dẫn chính thức của DNSE](https://hdsd.dnse.com.vn/san-pham-dich-vu/ami-x/ii.-cai-dat-amibroker/huong-dan-lay-api-key)):

1. Đăng nhập EntradeX → **Thông tin cá nhân → LightSpeed API**.
2. Chưa đăng ký thì bấm **Đăng ký** và ký hợp đồng (cần tài khoản giao dịch DNSE, đã xác thực email).
3. Sao chép **API Key**. **API Secret chỉ hiện một lần**, hãy lưu ngay. Nếu lỡ mất thì chọn **Tạo lại**
   (có thể làm AmiX mất kết nối cho tới khi dán key mới vào đó).

**Trong hộp thoại Kết nối DNSE:**

- Chọn môi trường (Production là dữ liệu thật; Sandbox dùng key riêng của sandbox), dán API Key và API Secret,
  bấm **Lưu & kết nối**. Thành công thì nhãn trên cùng chuyển thành "● Trực tiếp" và hộp thoại tự đóng.
- Tick **Lưu key vào .env** nếu muốn lần sau tự nối khi khởi động. Key chỉ được ghi **sau khi kết nối thành công**,
  nên gõ sai key sẽ không bị lưu lại.
- **Kết nối lại bằng key đang dùng**, **Ngắt kết nối** (giữ key), **Xoá key đã lưu** (xoá khỏi bộ nhớ và file `.env`),
  **Dùng dữ liệu demo**.
- Sai key thì app báo lỗi xác thực và **không tự thử lại** (tránh bị DNSE khoá do thử liên tục).
  Lỗi mạng thì app tự thử lại với thời gian chờ tăng dần.
- Hai lần kết nối phải cách nhau ít nhất 2,5 giây.

## Chấm điểm và học máy

**Điểm theo quy tắc** (`analytics.py`) gộp 5 nhóm từ nến ngày và dữ liệu realtime, mỗi nhóm có trọng số hiện rõ trong giao diện:
xu hướng 30% (giá so với SMA20/50/200, độ dốc SMA50), động lượng 25% (RSI14, MACD, lợi suất 10 phiên),
dòng tiền 15% (khối lượng 5/20 phiên, OBV), vị trí giá 10% (biên 60 phiên, Bollinger %B),
cung cầu trong phiên 20% (dư mua/bán 3 bước giá, so với giá tham chiếu), thị trường chung & sức mạnh tương đối so với VN-Index 15%
(xem mục dưới). Các trọng số được chuẩn hoá lại thành 100%; thiếu dữ liệu nhóm nào thì nhóm đó bị bỏ và trọng số chia lại. Kèm nhãn rủi ro biến động (ATR14 so với 1 năm gần nhất). Không có lịch sử thì **không** cho điểm tổng hợp.

**Học máy** (`ml.py`, bấm "Chạy phân tích ML" ở khung chi tiết): hồi quy logistic + random forest dự đoán xác suất giá
tăng sau 5 phiên. Kiểm định kiểu walk-forward có purge (không rò rỉ nhãn tương lai), rồi đo AUC, độ chính xác so với
"luôn đoán số đông", IC và p-value hoán vị theo khối. Chỉ khi đủ **mọi** ngưỡng (≥ 250 dự đoán ngoài mẫu, AUC > 0,52,
≥ 55% lượt kiểm tra có AUC > 0,5, p < 0,01) thì ML mới được tính vào điểm (30%); nếu không, giao diện ghi rõ
"Chưa chứng minh được lợi thế → KHÔNG tính vào điểm". Trên dữ liệu bước ngẫu nhiên, cổng này không cho lọt "lợi thế" giả
nào (0/12 và 0/8 trong kiểm thử); với dữ liệu thật, **phần lớn mã nhiều khả năng sẽ không qua cổng** và đó là kết quả đúng.

**Cần hiểu rõ:** đây là công cụ mô tả trạng thái kỹ thuật và hỗ trợ sàng lọc, **không** phải dự báo chắc chắn, không tính
phí/thuế/trượt giá/thanh khoản/tin tức, và quá khứ không đảm bảo tương lai. Qua cổng không có nghĩa là sẽ lãi. Nếu bạn
chạy ML cho rất nhiều mã, một số mã sẽ qua cổng chỉ do may rủi. Mọi quyết định đầu tư là của bạn.

**Lịch sử nến ngày** được tải qua REST của DNSE (5 năm, mặc định), lưu cache ở `data/hist/*.csv` và làm mới sau 6 giờ.
Định dạng phản hồi `/price/ohlc` mình **chưa kiểm chứng với tài liệu chính thức/dữ liệu thật** nên bộ đọc chấp nhận vài
dạng phổ biến và báo lỗi rõ nếu không nhận ra; đặt `LOG_RAW=1` để in phần đầu phản hồi thật nếu cần chỉnh.
App tự quy đổi nếu đơn vị giá lịch sử lệch 1000 lần so với giá realtime. REST giá có thể chỉ có ở môi trường production
(biến `DNSE_REST_URL` đổi địa chỉ). Chế độ demo dùng lịch sử giả lập (có nhãn).

## VN-Index: thị trường chung và sức mạnh tương đối

App tải lịch sử nến ngày của `VNINDEX` (đổi bằng `MARKET_INDEX`) rồi tính:

- **Trạng thái thị trường chung:** VN-Index so với SMA50/SMA200, độ dốc SMA50, lợi suất 20 phiên, khoảng cách tới đỉnh 1 năm → "Thuận lợi / Trung tính / Bất lợi".
- **Sức mạnh tương đối của mã:** mã hơn/kém VN-Index bao nhiêu điểm % trong 20 và 60 phiên, tỷ giá mã/VN-Index so với trung bình 50 phiên, kèm beta và tương quan 60 phiên (để tham khảo).
- Gộp thành thành phần "Thị trường chung & sức mạnh tương đối" (15% điểm). Thị trường **Bất lợi** còn kèm cảnh báo trong kế hoạch vào lệnh.
- **Backtest tách theo thị trường:** các lệnh tín hiệu được chia theo VN-Index đang trên/dưới SMA50 lúc vào lệnh để bạn thấy tín hiệu của mã hoạt động khác nhau thế nào. Mỗi nhóm chỉ có ít lệnh nên chỉ để tham khảo.
- **ML** nhận thêm các đặc trưng thị trường (sức mạnh tương đối, VN-Index so với SMA50/200, lợi suất 20 phiên) nhưng vẫn phải vượt cổng kiểm định ngoài mẫu mới được tính vào điểm.

**Nguồn dữ liệu chỉ số (chưa kiểm chứng với dữ liệu thật):** thử REST DNSE (loại "INDEX", rồi "STOCK"); nếu không được thì dùng
**Stooq** (CSV công khai `^vnindex`, đổi bằng `STOOQ_INDEX`, tắt bằng `STOOQ_FALLBACK=0`). Khi dùng Stooq, máy bạn gửi một yêu cầu
tới stooq.com (không kèm key hay thông tin tài khoản). Giao diện ghi rõ nguồn, ngày cập nhật và lý do nếu không tải được; khi đó điểm
vẫn tính nhưng không có thành phần thị trường. Dữ liệu vĩ mô thế giới (S&P 500, DXY, USD/VND...) **chưa có**.

## Kế hoạch vào lệnh, tỉ lệ thắng, hòa vốn

Khung chi tiết của mỗi mã có thêm hai mục (`strategy.py`):

- **Kế hoạch vào lệnh (tham khảo):** vùng mua hợp lý (dựa trên hỗ trợ gần nhất: SMA20/50, đáy gần đây), giá vào tham chiếu,
  cắt lỗ = vào − 2×ATR14, mục tiêu 1/2 = vào + 3×/6×ATR14 (lời/lỗ ≈ 1,5), kháng cự gần nhất, **điểm hòa vốn** (giá bán
  tối thiểu để lãi ròng = 0 sau phí mua, phí bán, thuế bán, trượt giá) và **tỷ lệ thắng tối thiểu để hòa vốn** với tỷ lệ
  lời/lỗ đó. Chỉ ghi "Đủ điều kiện" khi điểm kỹ thuật ≥ +25 và giá chưa chạy xa SMA20 (> 1,5 ATR); còn lại là
  "Chờ nhịp lùi" / "Chưa có tín hiệu" / "Chưa nên mua mới" và vùng chỉ để quan sát.
- **Kiểm chứng lịch sử của tín hiệu:** chạy lại quy tắc "điểm kỹ thuật cắt lên +25 → vào mở cửa phiên sau, cắt lỗ 2×ATR,
  chốt lời 3×ATR, tối đa 10 phiên, chỉ bán được từ T+2" trên lịch sử của chính mã đó, trừ phí/thuế/trượt giá, rồi báo
  **tỷ lệ thắng (kèm khoảng tin cậy), lời/lỗ trung bình, lợi suất trung bình mỗi lệnh, profit factor, tổng lợi suất so với mua & giữ,
  sụt giảm tối đa**. Quan trọng nhất: so với **vào lệnh ngẫu nhiên cùng cách thoát** (p-value), vì nếu tín hiệu không hơn
  vào ngẫu nhiên thì tỷ lệ thắng cao chỉ là do thị trường/thoát lệnh, không phải do tín hiệu.
- Quy tắc cố định từ trước, **không tối ưu theo từng mã** (tránh "vẽ đường cho hươu chạy"). Phí mặc định 0,15% mua,
  0,15% bán, thuế bán 0,1%, trượt giá 0,1% mỗi chiều; hãy chỉnh theo biểu phí thật của bạn bằng `FEE_BUY`, `FEE_SELL`, `TAX_SELL`, `SLIPPAGE` trong `.env`.
- Với dữ liệu 3–5 năm, mỗi mã thường chỉ có vài chục lệnh nên kết quả **dao động rất mạnh**; app sẽ ghi "Quá ít lệnh để kết luận"
  hoặc "Chưa thấy lợi thế" khi chưa đủ bằng chứng. Chưa mô phỏng giá trần/sàn, thanh khoản, lệnh không khớp, cổ tức.
  Kế hoạch (vùng mua theo hỗ trợ) chưa được backtest riêng; phần backtest dùng vào theo giá mở cửa phiên sau tín hiệu.

## Những điểm bạn cần tự kiểm tra lần đầu chạy thật

Mình dựng theo SDK và tài liệu DNSE, đã chạy thử trọn luồng với một máy chủ giả lập giao thức,
nhưng **chưa thể thử với dữ liệu DNSE thật** (không có key). Hãy đặt `LOG_RAW=1` trong `.env`
để in vài bản tin thô đầu tiên ra cửa sổ lệnh và đối chiếu:

1. **Đơn vị giá:** nếu giá hiện kiểu `25500` mà bạn muốn `25.50` thì đặt `PRICE_DIV=1000`.
2. **Bảng (board):** mặc định chỉ nhận bảng `G1` (`DNSE_BOARDS`). Nếu mã nào không có dữ liệu,
   xem tên bảng trong bản tin thô / tài liệu DNSE rồi thêm vào, ví dụ `G1,G3`.
3. **Tên chỉ số:** mặc định `VNINDEX,VN30,HNXINDEX,UPCOMINDEX` (`INDEXES`). Nếu thẻ chỉ số trống,
   kiểm tra tên đúng theo tài liệu DNSE.
4. **Lịch sử REST:** cột Điểm hiện "…" rồi "–" kèm thông báo lỗi trong khung phân tích nghĩa là chưa tải được lịch sử
   (key không có quyền REST giá, môi trường sandbox, hoặc định dạng phản hồi khác dự kiến). Xem cửa sổ lệnh với `LOG_RAW=1`.
5. **Key có dùng được cho app này không:** AmiX cũng nối WebSocket DNSE bằng một cặp key nên nhiều khả năng
   dùng chung được, nhưng lần chạy thật đầu tiên mới là phép thử.

## Giới hạn hiện tại

- Biểu đồ nến trên màn hình chỉ có nến nhận được **từ lúc bạn mở app**. Lịch sử nến ngày chỉ dùng cho phần chấm điểm/ML.
- ML chỉ chạy trên nến ngày (≥ 400 phiên), cho từng mã khi bạn bấm nút, mất vài giây tới vài chục giây.
- Tối đa 50 mã trong danh mục.
- Chưa rõ DNSE có giới hạn số kết nối WebSocket đồng thời trên một API key hay không (tài liệu chỉ nói
  tối đa 2.000 mã mỗi tài khoản). Nếu bật AmiX và app này cùng lúc mà một bên bị ngắt, hãy hỏi DNSE.

## Bảo mật

- API key/secret chỉ nằm ở backend. Secret đi **một chiều** từ trình duyệt tới backend khi bạn bấm kết nối,
  **không bao giờ được gửi ngược về trình duyệt**; giao diện chỉ hiện 4 ký tự cuối của key. Ô nhập bị xoá ngay sau khi gửi.
- Chỉ nhận key/đổi key khi bạn truy cập từ chính máy chạy app (`localhost`/`127.0.0.1`) hoặc qua HTTPS;
  truy cập từ máy khác trong mạng LAN bằng http thường sẽ bị chặn thao tác này.
- Mặc định chỉ lắng nghe `127.0.0.1` và từ chối kết nối WebSocket từ trang web có Origin khác.
- File `.env` là văn bản thường. Trên macOS/Linux app đặt quyền `600` (chỉ chủ sở hữu đọc được);
  trên Windows quyền do tài khoản người dùng của bạn quyết định, nên đừng chia sẻ thư mục này.
- **Đừng đưa `.env` lên GitHub** (đã có sẵn trong `.gitignore`).
- Đừng đặt biến môi trường `DEBUG=true` khi chạy: thư viện SDK của DNSE sẽ in tiêu đề yêu cầu (có API key) ra cửa sổ lệnh.
- Không mở ra Internet (`--host 0.0.0.0`) khi chưa tạo tài khoản đăng nhập (xem mục Đăng nhập và chia sẻ bên dưới); khi chưa có đăng nhập app không có xác thực người dùng,
  và dữ liệu sàn có thể có điều khoản về việc chia sẻ lại.

## Cấu trúc

```
start.button.bat   bấm đúp để chạy trên Windows
.env, watchlist.json, data/   key, danh sách mã và dữ liệu cá nhân của bạn (không đưa lên GitHub)
backend/           máy chủ
  app.py           FastAPI: nối DNSE, quản lý key/nguồn dữ liệu, phát cho trình duyệt (/ws)
  insight.py       dịch vụ phân tích nền: tải lịch sử, chấm điểm định kỳ, chạy ML theo yêu cầu
  readonly.py      chốt chặn: chỉ cho gọi các hàm dữ liệu thị trường của SDK
  auth.py, userstore.py   đăng nhập và lưu dữ liệu người dùng
  feeds/           lấy dữ liệu: nến ngày, VN-Index, tin tức, danh sách mã, điều chỉnh giá
  analysis/        chỉ báo, vùng giá, dòng tiền, nhóm Vingroup, kế hoạch vào lệnh, rủi ro
  learning/        mô hình học máy và kiểm định
  tracking/        nhật ký tín hiệu, theo dõi thực tế, hiệu suất
web/               giao diện: index.html, login.html, static/css, static/js (không cần build)
tools/             công cụ dòng lệnh, chạy ở thư mục gốc: python -m tools.adduser, tools.rulebt, tools.accum_bt
tests/             kiểm thử không cần mạng: python tests/run_all.py
docs/              tài liệu và ảnh
```

Thư viện biểu đồ [Lightweight Charts](https://github.com/tradingview/lightweight-charts) (TradingView, Apache-2.0)
nằm sẵn trong web/static/vendor nên không cần tải từ mạng; logo của thư viện hiện ở góc biểu đồ theo giấy phép.

## Biểu đồ ngày và mô hình giá (Fibonacci, Wyckoff)

- Khi chưa có giá trực tiếp (ngoài giờ giao dịch, cuối tuần), bảng giá và khung chi tiết hiện **giá đóng cửa phiên gần nhất** lấy từ lịch sử (có ghi rõ ngày), và biểu đồ tự chuyển sang **nến ngày**. Khi có giá trực tiếp, mọi thứ dùng giá trực tiếp như cũ.
- Hai nút **Fibonacci** và **Wyckoff** phía trên biểu đồ vẽ lớp phủ trên khung "Ngày":
  - **Fibonacci**: tìm sóng zigzag gần nhất (đảo chiều ≥ 2.5×ATR), vẽ thoái lui 23.6/38.2/50/61.8/78.6% và mở rộng 127.2/161.8%.
  - **Wyckoff** (bản quy tắc đơn giản hoá): nhận diện vùng đi ngang, phân loại tích luỹ / phân phối / xu hướng tăng / xu hướng giảm, đánh dấu Spring, Upthrust, SOS, SOW.
- **Giới hạn**: cả hai là công cụ quan sát theo quy tắc cố định, **chưa được kiểm chứng thống kê** như phần backtest. Wyckoff vốn mang tính diễn giải chủ quan nên bản này dễ nhận nhầm; độ tin cậy luôn ghi "thấp". Đừng dùng đơn lẻ để vào lệnh.

## Gợi ý mã, nhiều mô hình, so sánh ngành, kịch bản vào lệnh

- **Thêm mã có gợi ý**: gõ "S" sẽ hiện STB, SHB, SSB, SSI, SZC…; gõ tên không dấu ("ngan hang") cũng tìm được; phím ↑/↓ + Enter hoặc bấm chuột để chọn. Mã không có trong danh sách vẫn thêm được bằng Enter. Danh sách (tên, ngành, VN30) nằm trong `symbols.csv`, là danh sách tham khảo có thể lỗi thời, bạn sửa/thêm dòng tuỳ ý (UTF-8, cột `symbol,name,sector,vn30`).
- **Học máy chi tiết**: 3 mô hình (hồi quy logistic, rừng ngẫu nhiên, tăng cường gradient), thanh tiến độ từng bước, AUC từng mô hình, độ ổn định theo từng lượt kiểm tra, bảng "xác suất mô hình nói vs thực tế", yếu tố ảnh hưởng nhiều nhất, danh sách 4 điều kiện của cổng kiểm định. Trên 60 chuỗi ngẫu nhiên thuần túy, có 2 chuỗi (3%) vẫn vượt cổng do may rủi (ngưỡng danh nghĩa p < 1%), nên "đạt kiểm định" không phải bảo chứng.
- **Hội đồng 9 góc nhìn**: xu hướng, động lượng 12-1, động lượng ngắn hạn, đảo chiều về trung bình, đột phá Donchian 55, dòng tiền (CMF/OBV), chất lượng xu hướng (Kaufman), Ichimoku, sức mạnh tương đối (so với VN-Index và ngành), cộng ML. Mỗi mô hình được kiểm chứng ngay trên lịch sử của mã (10 phiên sau khi nghiêng mua, t hiệu chỉnh chồng lấn, ngưỡng chặt vì thử nhiều mô hình).
- **So sánh ngành**: app tự nạp nền lịch sử tối đa 8 mã cùng ngành (qua REST, có cache, nhẹ tay) rồi so điểm, lợi suất, biến động, sụt giảm, CVaR, điểm rủi ro với trung vị ngành. Ít mã nên chỉ mang tính tham khảo. Chế độ demo dùng dữ liệu giả cho các mã cùng ngành.
- **Rủi ro**: biến động, downside, sụt giảm tối đa, VaR/CVaR95, gap, beta, Sharpe/Sortino, thanh khoản; điểm 0–100 và xếp so với ngành.
- **Kịch bản vào lệnh**: mua nhịp lùi, mua đột phá, chia 3 lần mua; mỗi kịch bản có vùng vào, cắt lỗ, 3 mục tiêu, giá hòa vốn, tỷ lệ R, và **tần suất lịch sử** chạm mục tiêu trước cắt lỗ (đã trừ phí, thuế, trượt giá, T+2). Ô "Vốn" và "Rủi ro mỗi lệnh" tính số cổ phiếu (lô 100), lỗ nếu cắt lỗ và lãi ròng ở từng mục tiêu; giá trị lưu trên trình duyệt của bạn.
- **Lợi nhuận tối đa**: phân phối lãi/lỗ tối đa trong 5/10/20 phiên sau tín hiệu của chính mã (trung vị, P75, P90, P95), xác suất chạm +5/10/15/20%, nhịp tăng 20 phiên tốt nhất/tệ nhất trong năm, các mốc trần. Đây là mức đã từng xảy ra, không phải kỳ vọng.
- **Khuyến nghị tổng hợp**: xếp hạng 5 mức dựa trên điểm tổng hợp, mức đồng thuận của các mô hình, vị trí trong ngành, rủi ro, thị trường chung, Wyckoff; kèm lý do ủng hộ/thận trọng, mức bằng chứng thống kê, khối lượng gợi ý (giảm khi rủi ro cao, bằng chứng thấp hoặc thị trường yếu). Đây là xếp hạng theo quy tắc, không phải lời khuyên đầu tư cá nhân, chưa tính tin tức/cơ bản doanh nghiệp/khẩu vị rủi ro của bạn.

## Chỉ báo, Ichimoku, trendline, hỗ trợ/kháng cự
- Menu "Chỉ báo" trên biểu đồ: SMA20/50, Bollinger, Ichimoku (kèm mây), Supertrend, RSI, MACD, CMF.
- Hỗ trợ/kháng cự: gom các đỉnh/đáy fractal thành vùng (ít nhất 2 lần chạm), tối đa 3 vùng mỗi phía. Trendline chọn từ 8 đỉnh/đáy gần nhất; dưới 3 điểm chạm ghi "chưa xác nhận".
- Tab "Chỉ báo" kiểm chứng 10 tín hiệu trên tối đa 1300 phiên (vào ở giá mở cửa phiên sau, giữ 10 phiên, phí 0,5%). Mẫu dưới 12 lệnh ghi "Mẫu quá ít".

## Dòng tiền (tab "Dòng tiền")
CMF20, MFI14, OBV và A/D (có phân kỳ), khối lượng mua/bán chủ động ước tính, VWAP20, giá trị vào/ra ước tính (tỷ đồng), phiên khối lượng đột biến. Đây là ước tính từ giá và khối lượng, không phải dòng tiền thật của tổ chức hay khối ngoại.

## Kiểm thử chiến lược (tab "Chiến lược")
9 chiến lược (Ichimoku, SMA, RSI, MACD, Bollinger, Donchian, Supertrend, CMF, đồng thuận). Mô phỏng: vào ở giá mở cửa phiên sau, T+2 mới được bán, cắt lỗ/chốt lời có xử lý gap, phí mỗi chiều và thuế bán. Dữ liệu chia 70% trong mẫu / 30% ngoài mẫu; tham số chọn trên phần trong mẫu và chỉ báo cáo kết quả ngoài mẫu, so với mua giữ. Quét nhiều chiến lược dễ cho kết quả đẹp do may mắn; quá khứ không đảm bảo tương lai.

## Tin tức thời gian thực (tab "Tin tức")
- Tải RSS định kỳ, loại trùng, lưu 14 ngày. Gắn tin với mã (mã hoặc tên công ty), ngành, và nhóm vĩ mô (lãi suất, tỷ giá, giá dầu...), kèm sắc thái và tác động dự kiến tới ngành.
- Sắc thái chấm bằng từ khoá nên thô. Tin thường đã phản ánh vào giá. Bảng "phản ứng giá" (D+1, D+3, vượt VN-Index) chỉ mô tả, không chứng minh nhân quả, và chỉ có ý nghĩa sau vài tuần tích luỹ.
- Biến môi trường (`.env`): `NEWS=0` để tắt; `NEWS_POLL` giây giữa các lần tải (mặc định 180, tối thiểu 60); `NEWS_FEEDS="Tên|URL,Tên|URL"` để đổi nguồn; `NEWS_STORE` đường dẫn file lưu.
- Địa chỉ RSS mặc định (CafeF, VnExpress, Vietstock) chưa được kiểm chứng trên mạng thật. Nếu nguồn lỗi, tab hiện thông báo lỗi; hãy đặt `NEWS_FEEDS` bằng RSS bạn mở được.

## Giá vốn của bạn (tab "Giá vốn")
Nhập giá vốn (và số cổ phiếu nếu muốn) cho từng mã; app vẽ đường giá vốn trên biểu đồ và cho: lãi/lỗ ròng sau phí và thuế, hòa vốn thực tế, các mốc hỗ trợ/kháng cự/cắt lỗ kỹ thuật so với giá vốn, mức rủi ro (Thấp/Trung bình/Cao) và khuyến nghị theo quy tắc. Có thống kê mô tả: những lần trước giá đóng cửa quanh vùng giá vốn thì 10 phiên sau ra sao (ghi rõ khi mẫu quá ít). Giá vốn chỉ lưu trong trình duyệt của bạn. Khuyến nghị chỉ dựa trên giá và chỉ báo, không phải lời khuyên đầu tư.

## Bảng thị trường (panel "Thị trường")
Top tăng, top giảm, top khối lượng, top giá trị, khối ngoại ròng và bản đồ nhiệt theo ngành. Chỉ xếp hạng trong **danh mục bạn theo dõi** (app chỉ đăng ký giá cho các mã trong danh mục); nút "Thêm VN30" thêm 30 mã VN30 để bảng đầy đủ hơn. Bản đồ nhiệt tính trung bình ngành có trọng số theo giá trị giao dịch.

## Khối ngoại và sổ khớp lệnh
- Khối ngoại: kênh `foreign` của DNSE (mua/bán luỹ kế trong ngày, khối lượng và giá trị, room còn lại). Lịch sử theo ngày tự tích luỹ vào `data/foreign.json` từ lúc bạn chạy app. Số liệu chưa được đối chiếu với dữ liệu thật; `LOG_RAW=1` để xem bản tin gốc.
- **Tự doanh không có** trong nguồn dữ liệu DNSE nên app không hiển thị.
- Sổ khớp lệnh (tab "Khớp lệnh"): 60 lần khớp gần nhất, chiều mua/bán suy ra từ giá khớp so với giá chào mua/bán tốt nhất, kèm tổng khối lượng mua/bán chủ động. Đây là ước lượng và chỉ tính từ lúc app chạy.

## Cảnh báo giá và điểm
Nút "Cảnh báo" ở đầu trang. Điều kiện: giá ≥/≤, tăng/giảm trong ngày ≥ x%, điểm ≥/≤, điểm đổi vùng. Có ngày bắt đầu hiệu lực và ngày hết hạn, tuỳ chọn lặp lại (nghỉ 30 phút). Thông báo trên trang, âm báo và thông báo của trình duyệt. Cảnh báo lưu trong trình duyệt và **chỉ được kiểm tra khi trang web đang mở**.

## Chỉ số cơ bản (tab "Cơ bản")
DNSE không cấp báo cáo tài chính, nên bạn nhập EPS, BVPS, ROE, cổ tức, tăng trưởng; app tính P/E, P/B, tỷ suất cổ tức, PEG, giá ứng với các mức P/E, mức tham chiếu Graham và so với các mã cùng ngành bạn đã nhập. Số liệu lưu trong trình duyệt.

## Giá điều chỉnh (tab "Điều chỉnh giá")
Nến ngày không điều chỉnh cho cổ tức/thưởng/chia tách sẽ có "gap" giả làm méo SMA, RSI, backtest và học máy. **App không biết DNSE đã điều chỉnh hay chưa.** Vì vậy app dò các cú nhảy giá vượt biên độ sàn (chọn đúng sàn HOSE/HNX/UPCOM) và cho bạn xác nhận; tab có công thức tính hệ số cho cổ tức tiền, cổ phiếu thưởng, quyền mua và chia tách. Các sự kiện lưu trong `data/adjust.json`; toàn bộ chấm điểm, chỉ báo, backtest và học máy chạy trên giá đã điều chỉnh (giá gốc trong cache giữ nguyên). Giới hạn: cổ tức tiền nhỏ hơn biên độ (vd 3%) không tự dò được vì lẫn với biến động thật, phải nhập tay; khối lượng không được điều chỉnh; chế độ demo không áp điều chỉnh.

**Tự cập nhật theo tin tức.** Khi tab Tin tức đọc được tin về cổ tức, thưởng cổ phiếu, quyền mua hoặc chia tách của mã trong danh mục (mã phải có trong tiêu đề), app rút ngày giao dịch không hưởng quyền (ngày GDKHQ, hoặc ngày đăng ký cuối cùng trừ 1 ngày làm việc) và số liệu (đồng/cp, % mệnh giá 10.000đ, tỷ lệ a:b, giá phát hành) thành *đề xuất* trong `data/adjust_proposals.json`. Mỗi đề xuất được đối chiếu với giá GỐC: cổ phiếu thưởng và chia tách **chỉ tự áp dụng** khi bật "Tự động áp dụng" và giá gốc có đúng cú nhảy khớp hệ số (lệch tối đa 7%); nếu lịch sử không có cú nhảy thì app coi DNSE đã điều chỉnh sẵn ("có thể đã điều chỉnh sẵn") và không áp để tránh điều chỉnh hai lần. Cổ tức tiền và quyền mua luôn cần bạn bấm Áp dụng. Câu chữ tin RSS thực tế chưa được kiểm chứng; hãy đối chiếu thông báo của công ty.

## Phiên hôm nay và Tham chiếu/Trần/Sàn
Nến ngày trong cache chỉ được coi là mới khi được tải sau giờ đóng cửa (15:05, giờ Việt Nam) của phiên gần nhất; cuối tuần tính về thứ Sáu, chưa có lịch nghỉ lễ. Nếu đã quá giờ đóng cửa mà REST chưa có nến hôm nay, app thử lại mỗi 15 phút trong 6 giờ. Khi DNSE chưa gửi Tham chiếu/Trần/Sàn, app tự tính: TC = đóng cửa phiên trước, Trần/Sàn = TC ± biên độ (HOSE 7%, HNX 10%, UPCOM 15%), làm tròn theo bước giá; các ô này hiển thị nghiêng, gạch chấm kèm chú thích "ước tính". Sàn lấy theo thứ tự: bạn chọn ở tab Điều chỉnh giá, dữ liệu sec_def của DNSE, rồi ước từ biên độ lớn nhất trong lịch sử. Giá trực tiếp từ DNSE luôn được ưu tiên.

## Vị thế hiện tại và bộ lọc vùng giá hấp dẫn
**Vị thế hiện tại** (đầu tab Tổng quan): xu hướng so với SMA20/50/200, vị trí trong biên độ 1 năm, hợp lưu chỉ báo, hỗ trợ/kháng cự gần nhất, tỷ lệ lời/lỗ tới kháng cự và mức cắt lỗ gợi ý, kèm một kết luận theo quy tắc. Nếu bạn đã nhập giá vốn ở tab Giá vốn, khối này thêm lãi/lỗ ròng và khuyến nghị cho vị thế của bạn.

**Vùng giá hấp dẫn** (tab mới trong panel Thị trường, chấm bằng `valuezone.py`): mỗi mã trong danh mục có điểm 0–100 và nhãn Hấp dẫn (≥65), Theo dõi (50–64) hoặc Chưa. Điểm cộng khi giá sát hỗ trợ, xu hướng tăng, RSI 30–50 và lời/lỗ tới kháng cự ≥ 1,5; điểm trừ khi RSI quá mua, sát kháng cự hoặc không có hỗ trợ. Mã đang xu hướng giảm (dưới SMA50 và SMA200) bị khóa ở mức "Chưa" để tránh bắt dao rơi. Bộ lọc: nhãn, lời/lỗ tối thiểu, RSI, loại mã xu hướng giảm; lựa chọn được nhớ. Chỉ chấm các mã trong danh mục (bấm "Thêm VN30" để quét rộng hơn) và chỉ dựa trên giá/chỉ báo: không xét tin tức, cơ bản, thanh khoản; không phải lời khuyên đầu tư. Các ngưỡng điểm là quy tắc chọn tay, chưa được kiểm chứng bằng backtest.

## Giá trực tiếp trong các tab phân tích và đường dự báo
**Theo giá từng phiên.** Tổng quan và Vào lệnh do server tính trên nến ngày cộng nến tạm của phiên hiện tại (giá trực tiếp), và được tính lại khi giá/điểm đổi (tối thiểu 10–30 giây một lần). Tab Chỉ báo, khối Vị thế hiện tại, tab Giá vốn và điểm Vùng giá hấp dẫn cũng ghép giá trực tiếp thành nến tạm của hôm nay (chỉ khi là ngày thường và sau 9:00; giá bằng đóng cửa phiên trước thì bỏ qua, ví dụ ngày lễ). Ngoài giờ giao dịch các tab dùng nến đã đóng cửa.

**Dự báo trên biểu đồ** (nút "Dự báo", chỉ khung Ngày; nút bên cạnh đổi 5/10/20 phiên): hồi quy log-giá 40 phiên gần nhất, giảm một nửa độ dốc và chặn ở ±0,6σ/phiên, rồi vẽ đường trung tâm cùng dải ±1σ và ±2σ theo độ lệch chuẩn lợi suất 60 phiên (nở theo căn bậc hai của số phiên). Đây là **ngoại suy thống kê, không phải mô hình dự đoán**: khung ghi kèm kết quả kiểm chứng chính phương pháp này trên lịch sử của mã (tỷ lệ đoán đúng hướng so với tỷ lệ tăng nền, và tỷ lệ giá rơi trong dải ±1σ). Nếu tỷ lệ đúng hướng không hơn tỷ lệ nền thì đường dự báo không có giá trị dự đoán cho mã đó. Dải bất định không tính tin tức, sự kiện hay gap qua ngày nghỉ lễ (chưa có lịch lễ).

## Đăng nhập và chia sẻ cho người khác
Đăng nhập **tắt mặc định**: chưa có tài khoản nào thì app chạy như cũ (chỉ máy bạn mở được ở `127.0.0.1`). Khi có ít nhất một tài khoản, mọi trang, API và WebSocket đều yêu cầu đăng nhập.

1. Tạo tài khoản trên máy chạy app (mở cửa sổ lệnh trong thư mục dự án, đã `activate` môi trường ảo):
   - `python -m tools.adduser chu --admin` tài khoản toàn quyền của bạn.
   - `python -m tools.adduser khach1` tài khoản **chỉ xem** cho người được chia sẻ.
   - `python -m tools.adduser --list` xem danh sách; `python -m tools.adduser khach1 --delete` xóa (phiên đang mở của họ mất hiệu lực ngay).
   - Mật khẩu nhập tại cửa sổ lệnh (ít nhất 10 ký tự), không gửi qua chat. Tệp `data/users.json` chỉ lưu giá trị băm PBKDF2-SHA256 có muối.
2. Cho phép máy khác trong mạng vào: mở `start.bat` bằng Notepad, đổi `set HOST=127.0.0.1` thành `set HOST=0.0.0.0`. `start.bat` từ chối chạy nếu mở ra mạng mà chưa có `data\users.json`. Người khác mở `http://<IP máy bạn>:8080` rồi đăng nhập. Có thể cần cho phép cổng 8080 trong tường lửa Windows.
3. Vai trò chỉ xem: xem được bảng giá, biểu đồ, phân tích, tin tức; không đổi được API key, danh mục theo dõi, điều chỉnh giá, huấn luyện mô hình (server chặn, không chỉ ẩn nút). Mọi người dùng chung một kết nối DNSE và một danh mục theo dõi của bạn.
4. Bảo vệ khác: sai mật khẩu 5 lần thì khóa IP đó 5 phút; cookie phiên `HttpOnly`, `SameSite=Strict`, hết hạn sau 12 giờ, mất khi tắt app.

**Giới hạn cần biết:** đăng nhập qua `http` thường trong mạng LAN gửi mật khẩu không mã hóa. Chỉ dùng trong mạng tin cậy, hoặc đặt app sau HTTPS (proxy ngược như Caddy/nginx, hoặc đường hầm có xác thực) trước khi mở ra Internet. Nhập hoặc đổi API key vẫn chỉ được làm trực tiếp trên máy chạy app (localhost) hoặc qua HTTPS. Nhớ điều khoản dữ liệu của DNSE về việc chia sẻ lại số liệu. Chưa có đăng ký tài khoản qua web, đổi mật khẩu qua web, hay xác thực hai lớp.

## Lọc cổ phiếu và cảnh báo điểm vào hợp lý, lợi nhuận cao
Trong panel Thị trường, tab **Vùng giá hấp dẫn** có thêm:
- Nút nhanh **★ Điểm vào hợp lý, lợi nhuận cao**: mã phải đạt đủ các điều kiện sau: nhãn Hấp dẫn (điểm ≥ 65), không xu hướng giảm, giá cách hỗ trợ không quá 1,5 ATR và 3%, lời/lỗ tới kháng cự gần ≥ 1:2, lợi nhuận tới kháng cự ≥ 5%, RSI dưới 65. Điều kiện chặt nên thường chỉ có vài mã hoặc không có mã nào (trên dữ liệu thử ngẫu nhiên khoảng 1–2% thời điểm). Các ngưỡng 1:2 và 5% nằm ở đầu `valuezone.py` (`ENTRY_RR`, `ENTRY_UP`).
- Bộ lọc thêm: lợi nhuận tới kháng cự (≥ 5/8/10%), lời/lỗ, RSI, loại mã giảm; xếp theo điểm, lợi nhuận tiềm năng hoặc lời/lỗ. Bảng có cột "Lợi nhuận / rủi ro" (khoảng cách tới kháng cự gần và tới mức cắt lỗ gợi ý). "Lợi nhuận" là khoảng cách tới kháng cự, không phải lợi nhuận được đảm bảo.
- **Cảnh báo điểm vào**: nút 🔔 hoặc chọn "★ Điểm vào hợp lý, lợi nhuận cao" trong hộp Cảnh báo, mã chọn "Tất cả mã theo dõi" hoặc một mã. Báo khi một mã MỚI đạt điều kiện (mã đã đạt sẵn lúc tạo cảnh báo không báo ngay), không báo lặp khi vẫn đạt, và mỗi mã nghỉ 4 giờ giữa hai lần báo. Cảnh báo không tự tắt. Như các cảnh báo khác, nó lưu trong trình duyệt và chỉ kiểm tra khi trang đang mở.
Đây là bộ lọc theo quy tắc chưa được kiểm chứng bằng backtest, chỉ dựa trên giá và chỉ báo, không phải lời khuyên đầu tư.

## Tab Dòng điểm (điểm kỹ thuật theo từng phiên)
Tab "Dòng điểm" cạnh tab Chỉ báo cho thấy điểm kỹ thuật của mã đã thay đổi thế nào qua các phiên:
- **Biểu đồ đường** của 60 phiên gần nhất: Điểm tổng hợp (-100..+100) và 4 thành phần: Xu hướng (30%), Động lượng (25%), Dòng tiền (15%), Vị trí giá (10%). Bấm chip để ẩn/hiện từng đường; rê chuột để xem giá trị từng ngày.
- **Bảng nhiệt** 10/20/30 phiên (T0 là phiên mới nhất, ở bên phải; cuộn ngang được) cho điểm, từng thành phần và mức thay đổi so với phiên trước (Δ). Mục "Chỉ số hiển thị" chọn hàng cần xem. Ô xanh là dương, đỏ là âm, màu càng đậm giá trị càng lớn; "–" là chưa đủ dữ liệu.
- Điểm của mỗi phiên quá khứ được tính lại từ giá đã điều chỉnh bằng đúng công thức của điểm kỹ thuật trong app (`strategy.tech_components`), chỉ dùng dữ liệu đến hết phiên đó (không nhìn trước, có test). Phiên T0 dùng giá trực tiếp nên đổi theo giá khi đang giao dịch. Điểm này không gồm cung cầu trong phiên nên có thể lệch vài điểm so với điểm ở đầu cột phân tích.
- Đây là chỉ số của chính app, không phải điểm của phần mềm nào khác; nó cho thấy xu hướng cải thiện hay suy yếu, không dự đoán giá và không phải lời khuyên đầu tư.

## Dữ liệu cá nhân lưu trên máy chủ (nút "Dữ liệu")
Cảnh báo, giá vốn và các lần mua, chỉ số cơ bản, cài đặt chiến lược được lưu trong `data/user/<tài khoản>.json` (khi chưa bật đăng nhập là `_local.json`), mỗi tài khoản một tệp riêng. Đổi máy hoặc xóa dữ liệu trình duyệt không mất dữ liệu. Lần đầu mở bản mới, dữ liệu đang có trong trình duyệt tự được chuyển lên máy chủ. Máy chủ giữ 7 bản sao lưu theo ngày trong `data/user/_bak/`. Nút **Dữ liệu** trên thanh trên cùng cho xem trạng thái, xuất ra tệp JSON và nhập lại (có bước xác nhận). Khi tải dữ liệu từ máy chủ về, bản cũ trong trình duyệt được giữ tạm trong khóa `dnseLocalBak_*`. Nếu bạn sửa rồi đóng trang trước khi gửi xong, lần mở sau bản trong trình duyệt được ưu tiên và gửi lên. Hai máy cùng sửa một lúc thì bản lưu sau cùng thắng. Tài khoản chỉ xem vẫn dùng được kho này cho dữ liệu của chính mình.

## Tổng quan các khoản đang nắm (tab "Giá vốn")
Phía trên phần giá vốn từng mã có bảng gom tất cả các mã bạn đã nhập: số lượng, giá vốn trung bình, giá trị, lãi/lỗ ròng sau phí và thuế, tỷ trọng theo mã và theo ngành, mức cắt lỗ và số tiền sẽ mất nếu mọi lệnh chạm cắt lỗ. Mỗi mã nhập được nhiều lần mua (ngày, số lượng, giá), giá vốn tính bình quân gia quyền. Cắt lỗ lấy theo mức bạn tự đặt, nếu không thì mức kỹ thuật gợi ý, nếu chưa có thì −7%. Cảnh báo tập trung khi một mã vượt 30% hoặc một ngành vượt 40% giá trị (ngưỡng quy ước, không phải khuyến nghị). Mã chưa có số lượng hoặc chưa có giá bị loại khỏi tổng và được liệt kê riêng. Mức mất thực tế khi cắt lỗ có thể lớn hơn do giá nhảy cóc.

## Nhật ký tín hiệu và kiểm chứng (panel "Thị trường", tab "Nhật ký tín hiệu")
- **Tín hiệu thật:** khi một mã đạt ★ Điểm vào hợp lý lúc từ 14:30 ngày thường (giờ Việt Nam), app ghi một dòng vào `data/signals.json` (giá vào, mục tiêu = kháng cự gần, cắt lỗ gợi ý) rồi tự theo dõi 20 phiên sau. Chỉ ghi khi app đang chạy vào khung giờ đó và không ghi với dữ liệu demo. Đây là phép thử ngoài mẫu duy nhất.
- **Kiểm chứng lịch sử:** nút "Chạy kiểm chứng trên lịch sử" (chỉ tài khoản quản trị) chạy lại đúng bộ lọc trên khoảng 400 phiên gần nhất của mọi mã trong danh mục, mỗi ngày chỉ dùng dữ liệu tới ngày đó, cùng mã cách nhau tối thiểu 10 phiên. Kết quả lưu ở `data/signals_bt.json`.
- **Quy tắc kết quả:** chạm mục tiêu trước cắt lỗ = thắng; chạm cắt lỗ trước, hoặc cả hai trong một nến = thua; không chạm gì sau 20 phiên = hết hạn (tính theo giá đóng cửa). Có thêm lợi suất sau 5/10/20 phiên, R trung bình và mức so với "nền" (lợi suất trung bình mọi ngày của cùng mã trong cùng giai đoạn).
- **Giới hạn phải nhớ:** lợi suất là gộp, chưa trừ phí, thuế, trượt giá; ngưỡng bộ lọc do người viết chọn tay nhìn trên chính dữ liệu này nên kiểm chứng lịch sử thiên về lạc quan; dưới 30 tín hiệu thì không kết luận được gì (app gắn cờ "ít số liệu"). Chưa kiểm với dữ liệu DNSE thật. Không phải lời khuyên đầu tư.
