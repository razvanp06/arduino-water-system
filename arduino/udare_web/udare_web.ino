const int sensorPin = A0;
const int relayPin = 7;
int dryThreshold = 100;

void setup() {
  Serial.begin(9600);
  Serial.setTimeout(50);
  pinMode(relayPin, OUTPUT);
  digitalWrite(relayPin, LOW);
}

void loop() {
  if (Serial.available() > 0) {
    int newThreshold = Serial.parseInt();
    if (newThreshold > 0 && newThreshold < 1024) {
      dryThreshold = newThreshold;
    }
  }

  int value = analogRead(sensorPin);
  int watering = 0;

  if (value < dryThreshold) {
    digitalWrite(relayPin, HIGH);
    watering = 1;
  } else {
    digitalWrite(relayPin, LOW);
  }

  Serial.print(value);
  Serial.print(",");
  Serial.print(watering);
  Serial.print(",");
  Serial.println(dryThreshold);

  delay(500);
}
