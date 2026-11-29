# UniLink web (static) -> nginx
# เว็บเป็น HTML/CSS/JS ล้วน ไม่ต้อง build; เรียก Supabase ผ่าน fetch() จากเบราว์เซอร์
FROM nginx:1.27-alpine

# Render กำหนดพอร์ตผ่านตัวแปร PORT (ค่าเริ่มต้น 10000); image ของ nginx แทนค่า ${PORT} ในไฟล์ template ให้เอง
ENV PORT=10000
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY frontend/ /usr/share/nginx/html/

EXPOSE 10000
