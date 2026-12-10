# ev3dev2.sound - atrapa (wypisuje do konsoli)
class Sound(object):
    PLAY_WAIT_FOR_COMPLETE = 0
    PLAY_NO_WAIT_FOR_COMPLETE = 1
    PLAY_LOOP = 2

    def beep(self, args='', play_type=0):
        print('[dzwiek] beep')

    def tone(self, *args, **kwargs):
        print('[dzwiek] tone')

    def play_tone(self, frequency, duration, *args, **kwargs):
        print('[dzwiek] {} Hz, {} s'.format(frequency, duration))

    def play_note(self, note, duration, *args, **kwargs):
        print('[dzwiek] nuta {}'.format(note))

    def play_file(self, wav_file, *args, **kwargs):
        print('[dzwiek] {}'.format(wav_file))

    def speak(self, text, *args, **kwargs):
        print('[dzwiek] mowi: {}'.format(text))

    def play_song(self, song, *args, **kwargs):
        print('[dzwiek] piosenka')

    def get_volume(self, channel=None):
        return 100

    def set_volume(self, pct, channel=None):
        pass
