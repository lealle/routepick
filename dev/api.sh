# Local development only. /data is a named volume scoped to this Compose project.
export SPRING_DATASOURCE_URL='jdbc:h2:file:/data/routepick;MODE=Oracle;WRITE_DELAY=0'
export SPRING_DATASOURCE_USERNAME=sa
export SPRING_JPA_HIBERNATE_DDL_AUTO=update
export SPRING_DATASOURCE_DRIVER_CLASS_NAME=org.h2.Driver
# Keep one signing key next to the accounts, so a restart does not log everyone out.
if [ ! -s /data/login.key ]; then
  (umask 077; head -c 48 /dev/urandom | base64 > /data/login.key.new)
  mv /data/login.key.new /data/login.key
fi
export APPLICATION_SECURITY_JWT_SECRETKEY="$(cat /data/login.key)"
export APPLICATION_SECURITY_JWT_EXPIRATION=3600000
export APPLICATION_SECURITY_JWT_REFRESHTOKEN_EXPIRATION=1209600000
# The API docs need a login unless this is set. The Compose health check reads them too.
export APP_APIDOCSPUBLIC=true
export HASHIDS_SALT=routepick-demo HASHIDS_MINLENGTH=8
export GOOGLE_MAPS_APIKEY=offline GOOGLE_PLACES_APIKEY=offline
if [ -s /run/secrets/GOOGLE_MAPS_API_KEY ]; then
  GOOGLE_MAPS_APIKEY="$(cat /run/secrets/GOOGLE_MAPS_API_KEY)"
  GOOGLE_PLACES_APIKEY="$GOOGLE_MAPS_APIKEY"
fi
export APP_AIGENERATION_BASEURL=http://ai:8000
export APP_AIGENERATION_INTERNALAPIKEY="$(cat /internal/key)"
exec java -jar /app.jar
